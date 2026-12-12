import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { calendarDateInZone } from "./dates";
import { membershipAssignmentSchema, membershipHistoryPageSize, readTermProjection } from "./read";

const contextSchema = z.object({
  full_name: z.string().min(1).nullable(),
  member_id: z.uuid().nullable(),
  timezone: z.string().min(1).nullable(),
});
const purchasedBenefits = z.object({
  id: z.uuid(), purchased_benefits: z.array(z.string().min(1).max(320)).max(8).nullable(),
});

export async function readPurchasedBenefits(
  supabase: AuthenticatedUser["supabase"], gymId: string, memberId: string, termIds: string[],
) {
  if (!termIds.length) return new Map<string, string[] | null>();
  try {
    const { data, error } = await supabase.from("membership_assignments").select("id,purchased_benefits")
      .eq("gym_id",gymId).eq("member_id",memberId).in("id",termIds);
    if (error && ["42703","PGRST204"].includes(error.code)) return new Map<string, string[] | null>();
    const rows = z.array(purchasedBenefits).safeParse(data);
    if (error || !rows.success || rows.data.length !== termIds.length ||
      rows.data.some(row => !termIds.includes(row.id))) return null;
    return new Map(rows.data.map(row => [row.id,row.purchased_benefits]));
  } catch {
    return null;
  }
}

export async function readMemberDashboard(supabase: AuthenticatedUser["supabase"], gymId: string, page: number, includeBenefits = false) {
  const unavailable = { kind: "unavailable" } as const;
  try {
    const access = await supabase.rpc("member_dashboard_context", { p_gym_id: gymId }, { get: true }).maybeSingle();
    if (access.error?.code === "PGRST202") return { kind: "pending" } as const;
    const context = contextSchema.safeParse(access.data);
    if (access.error || !context.success) return unavailable;

    const { full_name, member_id, timezone } = context.data;
    const name = full_name?.trim();
    const firstName = name ? Array.from(name.split(/\s+/, 1)[0]).slice(0, 48).join("") : undefined;
    if (!member_id) return { kind: "unlinked", firstName } as const;

    const today = timezone ? calendarDateInZone(timezone) : null;
    const terms = (fields: string) => supabase.from("membership_assignments").select(fields).eq("gym_id", gymId).eq("member_id", member_id);
    const offset = (page - 1) * membershipHistoryPageSize;

    const [history, current, nextReply, latest] = await Promise.all([
      readTermProjection(fields => terms(fields).order("starts_on", { ascending: false }).range(offset, offset + membershipHistoryPageSize)),
      today ? readTermProjection(fields => terms(fields).lte("starts_on", today).gt("ends_before", today).maybeSingle()) : null,
      today ? readTermProjection((fields,supportsAccess) => {
        const future=terms(fields).gt("starts_on",today);
        return (supportsAccess ? future.eq("access_state","available") : future).order("starts_on").limit(1).maybeSingle();
      }) : null,
      page > 1 ? readTermProjection(fields => terms(fields).order("starts_on", { ascending: false }).limit(1).maybeSingle()) : null,
    ]);
    if (history.error || current?.error || nextReply?.error || latest?.error) return unavailable;

    const rows = z.array(membershipAssignmentSchema).safeParse(history.data);
    const currentTerm = membershipAssignmentSchema.nullable().safeParse(current?.data ?? null);
    const nextTerm = membershipAssignmentSchema.nullable().safeParse(nextReply?.data ?? null);
    if (!rows.success || !currentTerm.success || !nextTerm.success) return unavailable;
    const mostRecent = membershipAssignmentSchema.nullable().safeParse(latest ? latest.data : rows.data[0] ?? null);
    if (!mostRecent.success) return unavailable;
    const featured = today ? currentTerm.data ?? nextTerm.data ?? mostRecent.data : null;
    const next = currentTerm.data ? nextTerm.data : null;
    const visibleHistory = rows.data.slice(0, membershipHistoryPageSize);
    const benefits = includeBenefits ? await readPurchasedBenefits(supabase,gymId,member_id,
      [...new Set([...visibleHistory,featured,next].flatMap(term=>term?[term.id]:[]))]) : undefined;
    return {
      kind: "ready", firstName, memberId: member_id, timezone, today, hasTerms: Boolean(mostRecent.data),
      featured, benefits,
      next,
      history: visibleHistory,
      hasNext: rows.data.length > membershipHistoryPageSize,
    } as const;
  } catch {
    return unavailable;
  }
}

export type MemberDashboardData = Awaited<ReturnType<typeof readMemberDashboard>>;
