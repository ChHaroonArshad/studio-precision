import "server-only";

import { z } from "zod";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

const profileRow = z.object({
  contact_email:z.string().nullable(), contact_phone:z.string().nullable(),
  specialty:z.string().nullable(), qualifications:z.string().nullable(),
  experience_years:z.number().int().min(0).max(80).nullable(), updated_at:z.iso.datetime({offset:true}),
});
type Supabase = AuthenticatedUser["supabase"];

export async function readTrainerProfile(supabase: Supabase, gymId: string, trainerId: string) {
  try {
    const { data,error } = await supabase.from("trainer_operational_profiles")
      .select("contact_email,contact_phone,specialty,qualifications,experience_years,updated_at")
      .eq("gym_id",gymId).eq("trainer_id",trainerId).maybeSingle();
    if (error && ["PGRST205","42P01"].includes(error.code)) return { kind:"pending" } as const;
    if (error) return { kind:"unavailable" } as const;
    return {kind:"ready", profile:data === null ? null : profileRow.parse(data)} as const;
  } catch {
    return { kind:"unavailable" } as const;
  }
}

export async function readTrainerSpecialties(supabase: Supabase, gymId: string, trainerIds: string[]) {
  try {
    if (trainerIds.length === 0) return new Map<string,string>();
    const { data,error } = await supabase.from("trainer_operational_profiles").select("trainer_id,specialty")
      .eq("gym_id",gymId).in("trainer_id",trainerIds);
    if (error) return new Map<string,string>();
    const rows=z.array(z.object({trainer_id:z.uuid(),specialty:z.string().nullable()})).parse(data);
    return new Map(rows.flatMap(row=>row.specialty ? [[row.trainer_id,row.specialty]] : []));
  } catch {
    return new Map<string,string>();
  }
}
