"use server";

import { createHash, randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";

import { requireGymRole } from "@/lib/auth/gym-access";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { submittedOnboardingFields, tenantInvitation, type OnboardingState } from "@/lib/auth/onboarding-model";

const unavailable = { status: "error", message: "This invitation action is unavailable." } as const;

export async function manageGymInvitation(gym: string, id: string, operation: "issue" | "resend" | "revoke",
  previousId: string | null, previousEmail: string | null, _state: OnboardingState, form: FormData): Promise<OnboardingState> {
  const local = localOnboardingOrigins();
  if (!local || !z.uuid().safeParse(id).success || (previousId && !z.uuid().safeParse(previousId).success)) return unavailable;
  const access = await requireGymRole(gym, "gym_admin");
  if (access.kind !== "authorized") return unavailable;
  const issue = operation === "issue" ? tenantInvitation.safeParse(submittedOnboardingFields(form, ["email", "role", "member"])) : null;
  if (issue && !issue.success) return { status: "error", message: "Enter a valid email and choose Trainer or Member. Only a Member invitation can link a walk-in record." };
  if (operation === "revoke" && form.get("confirm") !== "yes") return { status: "error", message: "Confirm that you want to revoke this invitation." };
  const email = issue?.data.email ?? previousEmail;
  if (operation !== "revoke" && (!email || !email.endsWith(".test"))) return { status: "error", message: "Use an example.test recipient for local invitation delivery." };
  const token = randomBytes(32).toString("hex");
  let recorded = false;
  try {
    const { data, error } = await access.supabase.rpc("manage_tenant_invitation", {
      p_gym: access.membership.gymId, p_id: id, p_previous: previousId, p_email: email ?? null,
      p_role: issue?.data.role ?? null, p_member: issue?.data.member || null,
      p_digest: operation === "revoke" ? null : createHash("sha256").update(token).digest("hex"), p_action: operation,
    });
    if (error) return unavailable;
    if (data === "unchanged" || data === "revoked") {
      refresh();
      return { status: "success", message: data === "revoked" ? "Invitation revoked." : "This request was already applied." };
    }
    if (data === "limited") return { status: "error", message: "Invitation request limit reached. Try again in a minute." };
    if (data !== "issued") return { status: "error", message: "Check pending invitations and make sure the selected member is active and unlinked." };
    recorded = true;
    const delivery = await fetch(local.api + "/studio-test/invitation", {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, email, path: "/signup/join#" + token }),
    });
    if (!delivery.ok) return { status: "error", message: "Invitation stored. The local mailbox did not accept delivery. Reload before resending." };
    refresh();
    return { status: "success", message: "Invitation sent to the synthetic mailbox." };
  } catch {
    return recorded ? { status: "error", message: "Invitation stored. Delivery could not be confirmed. Reload before resending." } : unavailable;
  }
}
