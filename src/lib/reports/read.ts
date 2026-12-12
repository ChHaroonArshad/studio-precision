import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { attendanceFrequencyPageSize,attendanceTotalsSchema,reportSchema,type ReportSelection } from "./model";

export async function readGymReport(client: AuthenticatedUser["supabase"],gymId: string,range: ReportSelection) {
  try {
    const {data,error} = range.plan
      ? await client.rpc("gym_report_plan",{p_gym:gymId,p_from:range.from??null,p_to:range.to??null,p_plan:range.plan})
      : await client.rpc("gym_report",{p_gym: gymId,p_from: range.from,p_to: range.to});
    if (error?.code === "22023") return {kind:"invalid"} as const;
    if (error?.code === "42501") return {kind:"denied"} as const;
    if (error) return {kind:["PGRST202","42883","42P01"].includes(error.code) ? "pending" : "unavailable"} as const;
    if (data?.kind === "limited") return {kind:"limited"} as const;
    if (data?.kind === "plan_unavailable") return {kind:"plan_unavailable"} as const;
    const value = reportSchema.safeParse(data);
    if (range.plan && value.success && value.data.kind === "ready" && value.data.plan !== range.plan) return {kind:"unavailable"} as const;
    return value.success ? value.data : {kind:"unavailable"} as const;
  } catch {
    return {kind:"unavailable"} as const;
  }
}

const frequency = z.union([
  z.object({kind:z.enum(["limited","unconfigured","plan_unavailable"])}),
  z.object({kind:z.literal("ready"),
    totals:attendanceTotalsSchema.optional(),
    plans:z.array(z.object({id:z.uuid(),name:z.string()})).max(200),
    rows:z.array(z.object({id:z.uuid(),full_name:z.string(),member_number:z.string(),visits:z.number().int().positive()})).max(attendanceFrequencyPageSize+1),
  }),
]);

export async function readAttendanceFrequency(client:AuthenticatedUser["supabase"],gymId:string,from:string,to:string,plan:string|null,page:number) {
  try {
    const {data,error}=await client.rpc("attendance_frequency",{p_gym:gymId,p_from:from,p_to:to,p_plan:plan,p_page:page});
    if (error?.code==="22023") return {kind:"invalid"} as const;
    if (error) return {kind:"unavailable"} as const;
    return frequency.safeParse(data).data??{kind:"unavailable"} as const;
  } catch {
    return {kind:"unavailable"} as const;
  }
}
