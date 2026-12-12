import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { memberSearchOrFilter } from "@/lib/members/directory";
import { maxPlanPriceMinor } from "@/lib/membership-plans/catalogue";
import { calendarDateInZone, isCalendarDate } from "./dates";

type Supabase = AuthenticatedUser["supabase"];
const calendarDate = z.string().refine(isCalendarDate);
const planTerms = z.object({
  duration_months: z.number().int().min(1).max(60),
  price_minor: z.union([
    z.number().int().min(1).max(maxPlanPriceMinor).transform(String),
    z.string().regex(/^[1-9][0-9]{0,11}$/),
  ]),
  currency: z.string().regex(/^[A-Z]{3}$/),
  currency_minor_digits: z.number().int().min(0).max(3),
});
export const membershipAssignmentSchema = planTerms.extend({
  id: z.uuid(),
  previous_id: z.uuid().nullable(),
  plan_name: z.string().min(1),
  starts_on: calendarDate,
  ends_before: calendarDate,
  access_state: z.enum(["available","suspended","cancelled"]).optional(),
  access_revision: z.number().int().nonnegative().optional(),
  access_changed_at: z.iso.datetime({ offset:true }).nullable().optional(),
});
const planOption = planTerms.extend({ id: z.uuid(), name: z.string().min(1) });

export type MembershipAssignment = z.infer<typeof membershipAssignmentSchema>;
export type AssignmentPlanOption = z.infer<typeof planOption>;
export const membershipAssignmentFields = "id,previous_id,plan_name,starts_on,ends_before,duration_months,price_minor,currency,currency_minor_digits";
const termAccessFields = ",access_state,access_revision,access_changed_at";
export async function readTermProjection<T extends { error: { code?: string } | null }>(
  request: (fields: string, supportsAccess: boolean) => PromiseLike<T>, suffix = "",
) {
  const result = await request(membershipAssignmentFields + termAccessFields + suffix,true);
  return result.error && ["42703","PGRST204"].includes(result.error.code ?? "")
    ? await request(membershipAssignmentFields + suffix,false) : result;
}
export const membershipHistoryPageSize = 12;
const pageSize = membershipHistoryPageSize;
const registerMember = z.object({ id: z.uuid(), full_name: z.string(), member_number: z.string() });
const registerRow = membershipAssignmentSchema.extend({ member: registerMember });
const registerMemberProjection = ",member:members!membership_assignment_member_fk!inner(id,full_name,member_number)";
const minorUnits = z.string().regex(/^-?\d{1,12}$/);
const termBalance = z.discriminatedUnion("recognized", [
  z.object({ recognized: z.literal(false), due_minor: z.null(), paid_minor: z.null(), outstanding_minor: z.null() }),
  z.object({ recognized: z.literal(true), due_minor: minorUnits, paid_minor: minorUnits, outstanding_minor: minorUnits }),
]);
export const membershipRegisterPageSize = 20;
export type RegisterStatus = "all" | "current" | "upcoming" | "expired" | "suspended" | "cancelled";
export type RegisterFilters = {
  status: RegisterStatus; search: string; plan?: string; from?: string; to?: string; sort?: "latest" | "expiry";
};
const enhancedRegister = z.object({
  timezone: z.string().nullable(), today: calendarDate.nullable(), invalid_selection: z.boolean(),
  plans: z.array(z.object({ id:z.uuid(), name:z.string() })).max(201),
  rows: z.array(registerRow.extend({ balance:z.object({ paid:minorUnits,outstanding:minorUnits }).nullable() })).max(21),
});

export async function readEnhancedMembershipRegister(supabase: Supabase, gymId: string, filters: RegisterFilters, page: number) {
  try {
    const { data,error } = await supabase.rpc("admin_membership_register",{p_gym:gymId,p_filters:filters,p_page:page});
    if (error) return { kind:["PGRST202","42883"].includes(error.code ?? "") ? "pending" : "unavailable" } as const;
    const parsed = enhancedRegister.safeParse(data);
    if (!parsed.success) return { kind:"unavailable" } as const;
    return { kind:"ready", ...parsed.data, rows:parsed.data.rows.slice(0,membershipRegisterPageSize),
      more:parsed.data.rows.length>membershipRegisterPageSize } as const;
  } catch {
    return { kind:"unavailable" } as const;
  }
}

export async function readMembershipRegister(supabase: Supabase, gymId: string, today: string, status: RegisterStatus, search: string, page: number) {
  try {
    // These filters are supported by the specialized, lifecycle-aware register RPC.
    if (status === "suspended" || status === "cancelled") return null;
    const start = (page - 1) * membershipRegisterPageSize;
    const { data, error } = await readTermProjection((fields, supportsAccess) => {
      let query = supabase.from("membership_assignments").select(fields).eq("gym_id", gymId);
      if (status === "current") query = query.lte("starts_on", today).gt("ends_before", today);
      if (status === "upcoming") query = query.gt("starts_on", today);
      if (status === "expired") query = query.lte("ends_before", today);
      if (supportsAccess && status !== "all") query = query.neq("access_state","cancelled");
      if (supportsAccess && status === "current") query = query.eq("access_state","available");
      if (search) query = query.or(memberSearchOrFilter(search), { referencedTable: "member" });
      return query.order("starts_on", { ascending: false }).order("id").range(start, start + membershipRegisterPageSize);
    },registerMemberProjection);
    if (error) return null;
    const rows = z.array(registerRow).safeParse(data);
    return rows.success ? { rows: rows.data.slice(0, membershipRegisterPageSize), more: rows.data.length > membershipRegisterPageSize } : null;
  } catch {
    return null;
  }
}

export async function readMembershipTerm(supabase: Supabase, gymId: string, termId: string) {
  try {
    const { data, error } = await readTermProjection(fields => supabase.from("membership_assignments")
      .select(fields).eq("gym_id", gymId).eq("id", termId).maybeSingle(),registerMemberProjection);
    if (error) return { kind: "unavailable" } as const;
    if (!data) return { kind: "missing" } as const;
    const term = registerRow.safeParse(data);
    if (!term.success || term.data.id !== termId) return { kind: "unavailable" } as const;
    const reply = await supabase.rpc("membership_term_balance", { p_gym: gymId, p_term: termId }, { get: true })
      .then(({ data, error }) => error ? null : termBalance.safeParse(data).data ?? null, () => null);
    const { data: next } = await supabase.from("membership_assignments").select("id")
      .eq("gym_id",gymId).eq("member_id",term.data.member.id).eq("previous_id",termId).maybeSingle();
    const nextId = z.uuid().safeParse(next?.id).data ?? null;
    return { kind: "ready", term: term.data, balance: reply, nextId } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export function membershipHistoryPage(page?: string | string[]) {
  return typeof page === "string" && /^[1-9][0-9]{0,5}$/.test(page) ? Number(page) : 1;
}

export async function readMembershipTimeline(supabase: Supabase, gymId: string, memberId: string, page: number) {
  const entries = (fields: string) => supabase.from("membership_assignments").select(fields).eq("gym_id", gymId).eq("member_id", memberId);
  const start = (page - 1) * pageSize;
  try {
    const [history, settings] = await Promise.all([
      readTermProjection(fields => entries(fields).order("starts_on", { ascending: false }).range(start, start + pageSize)),
      supabase.from("gym_settings").select("timezone").eq("gym_id", gymId).maybeSingle(),
    ]);
    if (history.error) return { kind: ["PGRST205", "42P01", "42501"].includes(history.error.code) ? "pending" : "unavailable" } as const;
    const parsed = z.array(membershipAssignmentSchema).safeParse(history.data);
    if (!parsed.success || settings.error) return { kind: "unavailable" } as const;
    const zone = z.object({ timezone: z.string().min(1) }).nullable().safeParse(settings.data);
    if (!zone.success) return { kind: "unavailable" } as const;
    const timezone = zone.data?.timezone ?? null;
    const today = timezone ? calendarDateInZone(timezone) : null;

    const [latestResponse, currentResponse] = await Promise.all([
      page > 1 ? readTermProjection(fields => entries(fields).order("starts_on", { ascending: false }).limit(1).maybeSingle()) : null,
      today ? readTermProjection(fields => entries(fields).lte("starts_on", today).gt("ends_before", today).maybeSingle()) : null,
    ]);
    if (latestResponse?.error || currentResponse?.error) return { kind: "unavailable" } as const;
    const latest = membershipAssignmentSchema.nullable().safeParse(latestResponse ? latestResponse.data : parsed.data[0] ?? null);
    const current = membershipAssignmentSchema.nullable().safeParse(currentResponse?.data ?? null);
    if (!latest.success || !current.success) return { kind: "unavailable" } as const;
    return { kind: "ready", timezone, today, latest: latest.data, current: current.data,
      history: parsed.data.slice(0, pageSize), hasNext: parsed.data.length > pageSize } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export async function readAssignmentPlanOptions(supabase: Supabase, gymId: string) {
  const options: AssignmentPlanOption[] = [];
  const size = 100;
  try {
    for (let start = 0; ; start += size) {
      const { data, error } = await supabase.from("membership_plans")
        .select("id,name,duration_months,price_minor,currency,currency_minor_digits")
        .eq("gym_id", gymId).eq("status", "active").order("name").order("id").range(start, start + size - 1);
      const parsed = z.array(planOption).safeParse(data);
      if (error || !parsed.success) return null;
      options.push(...parsed.data);
      if (parsed.data.length < size) return options;
    }
  } catch {
    return null;
  }
}
