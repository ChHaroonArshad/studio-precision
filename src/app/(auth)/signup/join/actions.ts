"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { localOnboardingOrigins, tenantVerificationCookie, tenantVerificationCookieOptions, tenantVerificationPath } from "@/lib/auth/local-onboarding";
import { invitedSignup, onboardingName, submittedOnboardingFields, type OnboardingState } from "@/lib/auth/onboarding-model";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readVerifiedSession } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function startInvitedSignup(_state: OnboardingState, form: FormData): Promise<OnboardingState> {
  const local = localOnboardingOrigins();
  const unavailable = { status: "error", message: "Registration is unavailable. Reopen the invitation or sign in with the invited email." } as const;
  const next = { status: "success", message: "If this invitation can be used to create an account, open the verification link in this browser. If you already have an account, sign in and reopen the invitation." } as const;
  if (!local || !(form instanceof FormData)) return unavailable;
  const input = invitedSignup.safeParse(submittedOnboardingFields(form, Object.keys(invitedSignup.shape)));
  if (!input.success) return { status: "error", message: "Enter your name, the invited test email and a valid password. Open the original invitation to continue." };

  try {
    const client = await createServerSupabaseClient({ writable: true });
    if ((await readVerifiedSession(client)).kind !== "missing") return unavailable;
    const proof = randomBytes(32).toString("hex");
    const { data: allowed, error: proofError } = await client.rpc("prepare_tenant_invitation_signup", {
      p_token: input.data.token, p_email: input.data.email, p_name: input.data.name,
      p_challenge: createHash("sha256").update(proof).digest("hex"),
    });
    if (proofError) return unavailable;
    // Use the same response for an unusable invitation, an existing account, and an accepted signup.
    if (allowed !== true) return next;
    const { data, error } = await client.auth.signUp({
      email: input.data.email, password: input.data.password,
      options: { emailRedirectTo: local.app + tenantVerificationPath },
    });
    if (data?.session) {
      await client.auth.signOut({ scope: "local" });
      return unavailable;
    }
    if (error && (error.status ?? 0) >= 500) return unavailable;
    if (!error) (await cookies()).set(tenantVerificationCookie, proof, { ...tenantVerificationCookieOptions, maxAge: 1800 });
    return next;
  } catch {
    return unavailable;
  }
}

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
