"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";
import { requireGymRole } from "@/lib/auth/gym-access";
import { trainerProfileSchema, type TrainerProfileValues } from "@/lib/trainers/profile-model";
import { readTrainerRoster } from "@/lib/trainers/read";
import { trainerDetailsHref, trainerRosterHref } from "@/lib/trainers/routes";

export type TrainerProfileState =
  | { status:"idle" | "success" }
  | { status:"error"; message?:string; errors?:Partial<TrainerProfileValues>; values?:TrainerProfileValues };

export async function saveTrainerProfile(gymId: string, trainerId: string, revision: string | null,
  _state: TrainerProfileState, form: FormData): Promise<TrainerProfileState> {
  refresh();
  const access = await requireGymRole(gymId,"gym_admin");
  if (access.kind !== "authorized" || !z.uuid().safeParse(trainerId).success) {
    return {status:"error",message:"Active Gym Admin access is required."};
  }
  const keys = ["contactEmail","contactPhone","specialty","qualifications","experience"] as const;
  if ([...form.keys()].some(key=>!keys.some(field=>field===key) && !key.startsWith("$ACTION_"))
    || keys.some(key=>form.getAll(key).length!==1)
    || (revision!==null && !z.iso.datetime({offset:true}).safeParse(revision).success)) {
    return {status:"error",message:"Reopen the trainer profile and try again."};
  }
  const input = Object.fromEntries(keys.map(key=>[key,form.get(key)]));
  const values = Object.fromEntries(keys.map(key=>[key,typeof input[key]==="string" ? input[key].slice(0,1000) : ""])) as TrainerProfileValues;
  const parsed=trainerProfileSchema.safeParse(input);
  if (!parsed.success) {
    const {fieldErrors}=z.flattenError(parsed.error);
    return {status:"error",errors:Object.fromEntries(keys.map(key=>[key,fieldErrors[key]?.[0]])),values};
  }
  const gym=access.membership.gymId;
  const {supabase}=access;
  const update={
    contact_email:parsed.data.contactEmail||null,contact_phone:parsed.data.contactPhone||null,
    specialty:parsed.data.specialty||null,qualifications:parsed.data.qualifications||null,
    experience_years:parsed.data.experience==="" ? null : Number(parsed.data.experience),
  };
  const retry = { status:"error", message:"The profile changed or could not be saved. Review the latest record before trying again.", values } as const;
  try {
    const roster=await readTrainerRoster(supabase,gym,{ trainerId,activeOnly:true,limit:1 });
    if (roster.kind!=="ready" || roster.rows[0]?.trainer_id!==trainerId || roster.rows[0].trainer_status!=="active") {
      return {status:"error",message:"Choose an active trainer in this gym.",values};
    }
    const saved = revision===null
      ? await supabase.from("trainer_operational_profiles").insert({gym_id:gym,trainer_id:trainerId,...update})
      : await supabase.from("trainer_operational_profiles").update(update,{count:"exact"})
        .eq("gym_id",gym).eq("trainer_id",trainerId).eq("updated_at",revision);
    if (saved.error || (revision===null ? saved.status!==201 : saved.count!==1)) return retry;
  } catch {
    return retry;
  }
  revalidatePath(trainerDetailsHref(gym,trainerId));
  revalidatePath(trainerRosterHref(gym));
  return {status:"success"};
}
