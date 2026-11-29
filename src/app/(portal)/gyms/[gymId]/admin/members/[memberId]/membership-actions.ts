"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";

import { memberProfileHref } from "@/lib/members/directory-filters";
import { readMemberProfile } from "@/lib/members/profile";
import { isCalendarDate } from "@/lib/memberships/dates";

const planIdSchema = z.uuid();
type Fields = { planId: string; startsOn: string };
type FieldErrors = Partial<Fields>;
export type AssignmentState =
  | { status: "idle" }
  | { status: "error"; message: string; values?: Fields; errors?: FieldErrors; stale?: boolean }
  | { status: "success"; message: string };

export async function appendMembership(
  gymId: string, memberId: string, expectedLatestId: string | null,
  _previous: AssignmentState, form: FormData,
): Promise<AssignmentState> {
  function fail(message: string, details?: { values?: Fields; errors?: FieldErrors; stale?: boolean }): AssignmentState {
    refresh();
    return { status: "error", message, ...details };
  }

  if (typeof gymId !== "string") return fail("Gym Admin access is required.");
  const profile = await readMemberProfile(gymId, memberId);
  if (profile.kind !== "ready") return fail("This member is unavailable for membership changes.");
  if (profile.member.status !== "active") return fail("Archived members cannot receive memberships.");

  if (!(form instanceof FormData) || [...form.keys()].some((key) => key !== "planId" && key !== "startsOn" && !key.startsWith("$ACTION_"))
    || form.getAll("planId").length !== 1 || form.getAll("startsOn").length !== 1
    || (expectedLatestId !== null && !planIdSchema.safeParse(expectedLatestId).success)) {
    return fail("This submission is invalid. Reopen the membership form.");
  }

  const rawPlan = form.get("planId");
  const rawStart = form.get("startsOn");
  const values = {
    planId: typeof rawPlan === "string" ? rawPlan.slice(0, 36) : "",
    startsOn: typeof rawStart === "string" ? rawStart.slice(0, 10) : "",
  };
  const planId = planIdSchema.safeParse(rawPlan);
  const errors: FieldErrors = {};
  if (!planId.success) errors.planId = "Choose an active membership plan.";
  if (typeof rawStart !== "string" || !isCalendarDate(rawStart)) errors.startsOn = "Enter a valid start date.";
  if (errors.planId || errors.startsOn || !planId.success) return fail("Review the indicated fields.", { values, errors });

  const { membership, member, supabase } = profile;
  try {
    const { data, error } = await supabase.rpc("append_membership_assignment", {
      p_gym_id: membership.gymId, p_member_id: member.id, p_plan_id: planId.data,
      p_starts_on: values.startsOn, p_expected_latest_id: expectedLatestId,
    });
    if (["PT409", "23505", "40001"].includes(error?.code ?? "")) {
      return fail("The membership timeline changed. Review it before trying again.", { stale: true });
    }
    if (error?.code === "23P01") return fail("This period would overlap the membership timeline.", {
      values, errors: { startsOn: "Choose a date on or after the last term’s expiry." },
    });
    if (error?.code === "PT422") return fail("Check that the member and plan are active and gym settings are configured.", { values });
    if (["22008", "22023", "23514"].includes(error?.code ?? "")) {
      return fail("The membership date is outside the supported range.", { values, errors: { startsOn: "Choose a different date." } });
    }
    if (["42501", "PGRST202", "42883"].includes(error?.code ?? "")) {
      return fail("Membership changes are currently unavailable for this workspace.", { values });
    }
    if (error || !z.uuid().safeParse(data).success) return fail("We couldn’t confirm the save. Check the timeline before retrying.", { stale: true });
  } catch {
    return fail("We couldn’t confirm the save. Check the timeline before retrying.", { stale: true });
  }

  revalidatePath(memberProfileHref(membership.gymId, member.id));
  return { status: "success", message: expectedLatestId ? "Membership renewed." : "Membership assigned." };
}
