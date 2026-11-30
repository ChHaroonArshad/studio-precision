import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { calendarDateInZone } from "./dates";
import { membershipAssignmentFields, membershipAssignmentSchema, membershipHistoryPageSize } from "./read";

const contextSchema = z.object({
  full_name: z.string().min(1).nullable(),
  member_id: z.uuid().nullable(),
  timezone: z.string().min(1).nullable(),
});
export async function readMemberDashboard(supabase: AuthenticatedUser["supabase"], gymId: string, page: number) {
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
    const terms = () => supabase.from("membership_assignments").select(membershipAssignmentFields).eq("gym_id", gymId).eq("member_id", member_id);
    const offset = (page - 1) * membershipHistoryPageSize;

    const [history, current, next, latest] = await Promise.all([
      terms().order("starts_on", { ascending: false }).range(offset, offset + membershipHistoryPageSize),
      today ? terms().lte("starts_on", today).gt("ends_before", today).maybeSingle() : null,
      today ? terms().gt("starts_on", today).order("starts_on").limit(1).maybeSingle() : null,
      page > 1 ? terms().order("starts_on", { ascending: false }).limit(1).maybeSingle() : null,
    ]);
    if (history.error || current?.error || next?.error || latest?.error) return unavailable;

    const rows = z.array(membershipAssignmentSchema).safeParse(history.data);
    const currentTerm = membershipAssignmentSchema.nullable().safeParse(current?.data ?? null);
    const nextTerm = membershipAssignmentSchema.nullable().safeParse(next?.data ?? null);
    if (!rows.success || !currentTerm.success || !nextTerm.success) return unavailable;
    const mostRecent = membershipAssignmentSchema.nullable().safeParse(latest ? latest.data : rows.data[0] ?? null);
    if (!mostRecent.success) return unavailable;
    return {
      kind: "ready", firstName, timezone, today, hasTerms: Boolean(mostRecent.data),
      featured: today ? currentTerm.data ?? nextTerm.data ?? mostRecent.data : null,
      next: currentTerm.data ? nextTerm.data : null,
      history: rows.data.slice(0, membershipHistoryPageSize),
      hasNext: rows.data.length > membershipHistoryPageSize,
    } as const;
  } catch {
    return unavailable;
  }
}

export type MemberDashboardData = Awaited<ReturnType<typeof readMemberDashboard>>;
