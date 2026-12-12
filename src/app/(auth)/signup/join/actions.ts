"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { onboardingName, submittedOnboardingFields, type OnboardingState } from "@/lib/auth/onboarding-model";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";

export async function acceptGymInvitation(_state: OnboardingState, form: FormData): Promise<OnboardingState> {
  const unavailable = { status: "error", message: "This invitation is unavailable for your account." } as const;
  if (!localOnboardingOrigins()) return unavailable;
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated" || !user.emailVerified) return unavailable;
  const input = z.strictObject({ token: z.string().regex(/^[0-9a-f]{64}$/), name: onboardingName })
    .safeParse(submittedOnboardingFields(form, ["token", "name"]));
  if (!input.success) return { status: "error", message: "Enter your name and reopen the original invitation link if it is missing." };
  let result;
  try {
    const { data, error } = await user.supabase.rpc("accept_tenant_invitation", { p_token: input.data.token, p_name: input.data.name });
    if (error) return unavailable;
    result = data;
  } catch {
    return unavailable;
  }
  if (result === "accepted" || result === "already_accepted") redirect("/account");
  if (result === "expired") return { status: "error", message: "This invitation expired. Ask your gym administrator to resend it." };
  if (result === "conflict") return { status: "error", message: "This membership or member record needs review by the gym administrator." };
  if (result === "limited") return { status: "error", message: "Invitation request limit reached. Try again in a minute." };
  return unavailable;
}
