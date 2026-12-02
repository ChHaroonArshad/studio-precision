import "server-only";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { reportSchema,type ReportRange } from "./model";

export async function readGymReport(client: AuthenticatedUser["supabase"],gymId: string,range: ReportRange) {
  try {
    const {data,error} = await client.rpc("gym_report",{p_gym: gymId,p_from: range.from,p_to: range.to});
    if (error?.code === "22023") return {kind:"invalid"} as const;
    if (error?.code === "42501") return {kind:"denied"} as const;
    if (error) return {kind:["PGRST202","42883","42P01"].includes(error.code) ? "pending" : "unavailable"} as const;
    if (data?.kind === "limited") return {kind:"limited"} as const;
    const value = reportSchema.safeParse(data);
    return value.success ? value.data : {kind:"unavailable"} as const;
  } catch {
    return {kind:"unavailable"} as const;
  }
}
