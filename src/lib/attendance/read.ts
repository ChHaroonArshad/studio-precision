import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { contactPhoneFragment } from "@/lib/members/contacts";
import { memberSearchOrFilter } from "@/lib/members/directory";
import { calendarDateInZone } from "@/lib/memberships/dates";

import { attendancePageSize, type AttendanceFilters } from "./filters";

type Supabase = AuthenticatedUser["supabase"];
const visitFields = "attendance_date,checked_in_at,timezone";
const visitSchema = z.object({
  attendance_date: z.iso.date(),
  checked_in_at: z.iso.datetime({ offset: true }),
  timezone: z.string().min(1),
  session_tracked: z.boolean().optional(),
  checked_out_at: z.iso.datetime({ offset: true }).nullable().optional(),
});
const sessionFields = visitFields + ",session_tracked,checked_out_at";
const identitySchema = z.object({ id: z.uuid(), full_name: z.string().min(1), member_number: z.string().min(1) });
const logSchema = visitSchema.extend({ member_id: z.uuid(), member: identitySchema.omit({ id: true }) });
export type AttendanceVisit = z.infer<typeof visitSchema>;
export type AttendanceLogRow = z.infer<typeof logSchema>;
export type AttendanceCandidate = z.infer<typeof identitySchema>;

const unavailable = { kind: "unavailable" } as const;
const missingVisitColumns = (code?: string) => ["42703", "PGRST204"].includes(code ?? "");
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
    const ordinary = memberSearchOrFilter(search);
    const phone = contactPhoneFragment(search);
    const find = (filter: string) => supabase.from("members").select("id,full_name,member_number")
      .eq("gym_id", gymId).eq("status", "active").or(filter).order("full_name").order("member_number").limit(8);
    const response = await find(phone ? ordinary + ",contact_phone.imatch." + phone : ordinary);
    const { data, error } = phone && missingVisitColumns(response.error?.code) ? await find(ordinary) : response;
    if (error) return unavailable;
    return { kind: "ready", members: z.array(identitySchema).parse(data) } as const;
  } catch {
    return unavailable;
  }
}

export async function readCandidateEligibility(supabase: Supabase, gymId: string, today: string, graceDays: number, members: readonly AttendanceCandidate[]) {
  try {
    const ids=members.map(member=>member.id);
    const {data:eligible,error:eligibilityError}=await supabase.rpc("attendance_eligible_candidates",{p_gym:gymId,p_members:ids});
    if(!eligibilityError)return new Set(z.array(z.uuid()).max(8).parse(eligible));
    if(!["PGRST202","42883"].includes(eligibilityError.code))return null;
    const cutoff = new Date(today + "T00:00:00Z");
    cutoff.setUTCDate(cutoff.getUTCDate() - graceDays);
    const { data, error } = await supabase.from("membership_assignments").select("member_id")
      .eq("gym_id", gymId).in("member_id", ids)
      .lte("starts_on", today).gt("ends_before", cutoff.toISOString().slice(0, 10));
    if (error) return null;
    return new Set(z.array(z.object({ member_id: z.uuid() })).parse(data).map(row => row.member_id));
  } catch {
    return null;
  }
}

function adminAttendanceQuery(supabase: Supabase, gymId: string, date: string | null, search: string, fields = visitFields) {
  let log = supabase.from("attendance")
    .select(fields + ",member_id,member:members!attendance_member_fk!inner(full_name,member_number)", { count: "exact" })
    .eq("gym_id", gymId);
  if (date) log = log.eq("attendance_date", date);
  if (search) log = log.or(memberSearchOrFilter(search), { referencedTable: "member" });
  return log.order("attendance_date", { ascending: false }).order("checked_in_at", { ascending: false }).order("member_id");
}

export async function readAdminAttendance(supabase: Supabase, gymId: string, today: string, filters: AttendanceFilters) {
  const date = filters.date === "recent" ? null : filters.date || today;
  const start = (filters.page - 1) * attendancePageSize;
  try {
    const selectPage = (fields: string) => adminAttendanceQuery(supabase, gymId, date, filters.search, fields)
      .range(start, start + attendancePageSize - 1);
    const todayCount = date === today && !filters.search ? null : supabase.from("attendance")
      .select("attendance_date", { count: "exact", head: true }).eq("gym_id", gymId).eq("attendance_date", today);
    const [extended, daily] = await Promise.all([selectPage(sessionFields), todayCount]);
    const page = missingVisitColumns(extended.error?.code) ? await selectPage(visitFields) : extended;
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

export const attendanceExportLimit = 500;

const openVisitSchema = identitySchema.omit({ id: true }).extend({
  member_id: z.uuid(), attendance_date: z.iso.date(),
  checked_in_at: z.iso.datetime({ offset: true }), timezone: z.string().min(1),
});
export type OpenAttendanceVisit = z.infer<typeof openVisitSchema>;

export async function readOpenAttendanceVisits(supabase: Supabase, gymId: string) {
  try {
    const { data, error } = await supabase.rpc("open_attendance_visits", { p_gym: gymId }, { get: true });
    if (["PGRST202", "42883"].includes(error?.code ?? "")) return { kind: "pending" } as const;
    if (error) return unavailable;
    const { enabled, rows, grace_days: graceDays } = z.object({
      enabled: z.boolean(), grace_days: z.number().int().min(0).max(7), rows: z.array(openVisitSchema).max(21),
    }).parse(data);
    return { kind: "ready", enabled, graceDays, rows: rows.slice(0, 20), hasMore: rows.length > 20 } as const;
  } catch {
    return unavailable;
  }
}

export async function readAttendanceExport(supabase: Supabase, gymId: string, date: string | null, search: string) {
  try {
    const select = (fields: string) => adminAttendanceQuery(supabase, gymId, date, search, fields).range(0, attendanceExportLimit - 1);
    const extended = await select(sessionFields);
    const { data, error, count } = missingVisitColumns(extended.error?.code) ? await select(visitFields) : extended;
    if (error || count === null) return unavailable;
    if (count > attendanceExportLimit) return { kind: "too-large" } as const;
    const parsed = z.array(logSchema).safeParse(data);
    if (!parsed.success || parsed.data.length !== count) return unavailable;
    return { kind: "ready", rows: parsed.data } as const;
  } catch {
    return unavailable;
  }
}

export async function readMemberAttendance(supabase: Supabase, gymId: string, page: number, dates?: { from: string; to: string }) {
  // RLS resolves the signed-in account's active customer link. No member ID is taken from the URL.
  return readScopedVisits(supabase, gymId, page, dates);
}

export async function readMemberAttendanceCount(supabase: Supabase, gymId: string, dates: { from: string; to: string }) {
  try {
    const { count,error }=await supabase.from("attendance").select("attendance_date",{count:"exact",head:true})
      .eq("gym_id",gymId).gte("attendance_date",dates.from).lte("attendance_date",dates.to);
    return error ? undefined : z.number().int().nonnegative().safeParse(count).data;
  } catch {
    return undefined;
  }
}

export function readAdminMemberAttendance(supabase: Supabase, gymId: string, memberId: string, page: number, dates?: { from: string; to: string }) {
  return readScopedVisits(supabase, gymId, page, dates, memberId);
}

async function readScopedVisits(supabase: Supabase, gymId: string, page: number, dates?: { from: string; to: string }, memberId?: string) {
  try {
    const start = (page - 1) * attendancePageSize;
    const selectPage = (fields: string) => {
      let query = supabase.from("attendance").select(fields, { count: "exact" }).eq("gym_id", gymId);
      if (memberId) query = query.eq("member_id", memberId);
      if (dates) query = query.gte("attendance_date", dates.from).lte("attendance_date", dates.to);
      return query.order("attendance_date", { ascending: false }).range(start, start + attendancePageSize - 1);
    };
    let { data, error, count } = await selectPage(sessionFields);
    if (missingVisitColumns(error?.code)) ({ data, error, count } = await selectPage(visitFields));
    if (error) return readFailure(error.code);
    const total = z.number().int().nonnegative().parse(count);
    return { kind: "ready", rows: z.array(visitSchema).parse(data), count: total, hasNext: start + attendancePageSize < total } as const;
  } catch {
    return unavailable;
  }
}
