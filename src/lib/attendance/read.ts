import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { memberSearchOrFilter } from "@/lib/members/directory";
import { calendarDateInZone } from "@/lib/memberships/dates";

import { attendancePageSize, type AttendanceFilters } from "./filters";

type Supabase = AuthenticatedUser["supabase"];
const visitFields = "attendance_date,checked_in_at,timezone";
const visitSchema = z.object({
  attendance_date: z.iso.date(),
  checked_in_at: z.iso.datetime({ offset: true }),
  timezone: z.string().min(1),
});
const identitySchema = z.object({ id: z.uuid(), full_name: z.string().min(1), member_number: z.string().min(1) });
const logSchema = visitSchema.extend({ member_id: z.uuid(), member: identitySchema.omit({ id: true }) });
export type AttendanceVisit = z.infer<typeof visitSchema>;
export type AttendanceLogRow = z.infer<typeof logSchema>;
export type AttendanceCandidate = z.infer<typeof identitySchema>;

const unavailable = { kind: "unavailable" } as const;
function readFailure(code?: string) {
  return ["PGRST205", "42P01", "42501"].includes(code ?? "") ? { kind: "pending" } as const : unavailable;
}

export async function readAttendanceClock(supabase: Supabase, gymId: string) {
  try {
    const { data, error } = await supabase.from("gym_settings").select("timezone").eq("gym_id", gymId).maybeSingle();
    if (error) return unavailable;
    if (!data) return { kind: "unconfigured" } as const;
    const { timezone } = z.object({ timezone: z.string().min(1) }).parse(data);
    return { kind: "ready", timezone, today: calendarDateInZone(timezone) } as const;
  } catch {
    return unavailable;
  }
}

export async function findAttendanceCandidates(supabase: Supabase, gymId: string, search: string) {
  if (!search) return { kind: "ready", members: [] } as const;
  try {
    const { data, error } = await supabase.from("members").select("id,full_name,member_number")
      .eq("gym_id", gymId).eq("status", "active").or(memberSearchOrFilter(search))
      .order("full_name").order("member_number").limit(8);
    if (error) return unavailable;
    return { kind: "ready", members: z.array(identitySchema).parse(data) } as const;
  } catch {
    return unavailable;
  }
}

export async function readAdminAttendance(supabase: Supabase, gymId: string, today: string, filters: AttendanceFilters) {
  const date = filters.date === "recent" ? null : filters.date || today;
  const start = (filters.page - 1) * attendancePageSize;
  try {
    let log = supabase.from("attendance")
      .select(visitFields + ",member_id,member:members!attendance_member_fk!inner(full_name,member_number)", { count: "exact" })
      .eq("gym_id", gymId);
    if (date) log = log.eq("attendance_date", date);
    if (filters.search) log = log.or(memberSearchOrFilter(filters.search), { referencedTable: "member" });
    const selection = log.order("attendance_date", { ascending: false }).order("checked_in_at", { ascending: false })
      .order("member_id").range(start, start + attendancePageSize - 1);
    const todayCount = date === today && !filters.search ? null : supabase.from("attendance")
      .select("attendance_date", { count: "exact", head: true }).eq("gym_id", gymId).eq("attendance_date", today);
    const [page, daily] = await Promise.all([selection, todayCount]);
    if (page.error || daily?.error) return readFailure(page.error?.code ?? daily?.error?.code);
    const total = z.number().int().nonnegative().parse(page.count);
    return {
      kind: "ready", date, count: total, todayCount: daily ? z.number().int().nonnegative().parse(daily.count) : total,
      rows: z.array(logSchema).parse(page.data), hasNext: start + attendancePageSize < total,
    } as const;
  } catch {
    return unavailable;
  }
}

export async function readMemberAttendance(supabase: Supabase, gymId: string, page: number) {
  try {
    // RLS resolves the signed-in account's active customer link. No member ID is taken from the URL.
    const start = (page - 1) * attendancePageSize;
    const { data, error, count } = await supabase.from("attendance").select(visitFields, { count: "exact" })
      .eq("gym_id", gymId).order("attendance_date", { ascending: false })
      .range(start, start + attendancePageSize - 1);
    if (error) return readFailure(error.code);
    const total = z.number().int().nonnegative().parse(count);
    return { kind: "ready", rows: z.array(visitSchema).parse(data), count: total, hasNext: start + attendancePageSize < total } as const;
  } catch {
    return unavailable;
  }
}
