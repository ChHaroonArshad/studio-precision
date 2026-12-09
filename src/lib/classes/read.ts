import "server-only";

import type { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { classBoard,classCalendar,classRoster,classPageSize,waitlistBoard,type calendarView,type ClassView } from "./model";

type Supabase = AuthenticatedUser["supabase"];
type Result<T> = { kind:"ready"; data:T } | { kind:"pending"|"unavailable"|"denied" };

async function read<T>(client:Supabase,name:string,args:Record<string,unknown>,shape:z.ZodType<T>, get=true):Promise<Result<T>> {
  try {
    const {data,error}=await client.rpc(name,args,{get});
    if (error?.code==="42501") return {kind:"denied"};
    if (error) return {kind:["PGRST202","42883","42P01"].includes(error.code)?"pending":"unavailable"};
    const parsed=shape.safeParse(data);
    return parsed.success?{kind:"ready",data:parsed.data}:{kind:"unavailable"};
  } catch {
    return {kind:"unavailable"};
  }
}

export function readClassBoard(client:Supabase,gymId:string,view:ClassView,page:number) {
  return read(client,"class_board",{p_gym:gymId,p_view:view,p_offset:(page-1)*classPageSize},classBoard);
}

export function readClassRoster(client:Supabase,gymId:string,sessionId:string) {
  return read(client,"class_roster",{p_gym:gymId,p_session:sessionId},classRoster);
}

export function readStaffClassCalendar(
  client:Supabase,gymId:string,view:z.infer<typeof calendarView>,anchor:string|null,trainer:string|null,
) {
  return read(client,"staff_class_calendar",{p_gym:gymId,p_view:view,p_anchor:anchor,p_trainer:trainer},classCalendar,false);
}

export function readWaitlist(client:Supabase,gymId:string,sessionIds:string[], roster=false) {
  return read(client,"class_waitlist_board",{p_gym:gymId,p_sessions:sessionIds,p_roster:roster},waitlistBoard,false);
}
