"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireGymRole } from "@/lib/auth/gym-access";
import { crmCommands, crmHref, type CrmCommand } from "@/lib/crm/model";

export type CrmState = { status: "idle" } | { status: "success" | "error"; message: string; fields?: string[] };
const scope = z.strictObject({ lead: z.uuid().nullable(), revision: z.int().positive().max(2_147_483_647).nullable(), request: z.uuid() });
const response = z.object({ status: z.string(), id: z.uuid().nullable().optional() });
const messages: Record<string, string> = {
  stale: "This record changed. Reload it before saving again.", closed: "This lead is closed. Review its history before making changes.",
  staff_unavailable: "Choose an active staff member from this gym.", settings_required: "Configure the gym timezone before scheduling a date.",
  invalid_time: "Choose a future gym-local time that exists on this date.", ambiguous_time: "This time repeats. Choose the earlier or later occurrence.",
  invalid_transition: "This change is unavailable at the current stage or time.", not_due: "The follow-up is closed or not due yet.",
  reminder_disabled: "This recipient has turned off in-app service reminders.", already_reminded: "An in-app reminder was already recorded.",
  task_limit: "Complete or cancel an open follow-up before adding another.",
  referral_invalid: "Choose an active program and verify the referrer and referral code.", self_referral: "A member cannot refer themselves.",
  duplicate: "An existing record matches this request. Review the possible matches before trying again.",
  confirm_duplicate: "A member has the same name. Link the existing profile or confirm that the people are different.",
  member_unavailable: "Enter the unique member number of an active member in this gym.",
  already_converted: "This lead already has a linked member. Open their profile from the conversion details.",
};
const fail = (message: string): CrmState => ({ status: "error", message });

export async function saveCrm(gym: string, command: CrmCommand, context: z.infer<typeof scope>, _state: CrmState, form: FormData): Promise<CrmState> {
  const target = scope.safeParse(context);
  if (!z.uuid().safeParse(gym).success || !target.success || !Object.hasOwn(crmCommands, command) || !(form instanceof FormData)) {
    return fail("Refresh this page and try again.");
  }
  const access = await requireGymRole(gym, "gym_admin");
  if (access.kind !== "authorized") return fail("Lead management is unavailable for this gym.");
  const fields = [...form.entries()].filter(([key]) => !key.startsWith("$ACTION_"));
  if (new Set(fields.map(([key]) => key)).size !== fields.length) return fail("Some fields were submitted more than once.");
  const input = crmCommands[command].safeParse(Object.fromEntries(fields));
  if (!input.success) {
    const fields = Array.from(new Set(input.error.issues.flatMap(issue => typeof issue.path[0] === "string" ? [issue.path[0]] : [])));
    return { status: "error", message: "Check the submitted fields and try again.", fields };
  }
  const { lead, revision, request } = target.data;
  const authorizedGym = access.membership.gymId;
  const root = crmHref(authorizedGym);
  const { data, error } = await access.supabase.rpc("crm_write", {
    p_gym: authorizedGym, p_lead: lead, p_revision: revision, p_request: request, p_kind: command, p: input.data,
  });
  if (error) {
    if (["42883", "PGRST202"].includes(error.code)) return fail("Lead management is awaiting database activation.");
    if (["22023", "22007", "22008", "22P02", "23514"].includes(error.code)) return fail("Review the contact details, dates, and selected records.");
    if (error.code === "42501") return fail("You no longer have access to make this change.");
    return fail("The change could not be confirmed. Refresh the page before retrying.");
  }
  const result = response.safeParse(data);
  if (!result.success) return fail("The change could not be confirmed. Refresh the page before retrying.");
  if (result.data.status !== "saved") {
    if (["already_converted", "stale"].includes(result.data.status)) {
      revalidatePath(root);
      if (lead) revalidatePath(`${root}/${lead}`);
    }
    return fail(Object.hasOwn(messages, result.data.status) ? messages[result.data.status] : "The change could not be saved.");
  }
  revalidatePath(root);
  if (lead) revalidatePath(`${root}/${lead}`);
  if (command === "task_remind") revalidatePath(`/gyms/${authorizedGym}/admin/notifications`);
  if (command === "convert") revalidatePath(`/gyms/${authorizedGym}/admin/members`);
  if (command === "lead_create" && result.data.id) redirect(`${root}/${result.data.id}`);
  return { status: "success", message: command === "convert" ? "Lead converted. The member profile is linked." :
    command === "task_remind" ? "The in-app reminder was recorded." : "Saved." };
}
