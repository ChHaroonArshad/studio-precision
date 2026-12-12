"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { ownerProfile, ownerSignup, submittedOnboardingFields, type OnboardingState } from "@/lib/auth/onboarding-model";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readVerifiedSession } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const unavailable = { status: "error", message: "Local owner registration is unavailable." } as const;
const status = { status: "success", message: "If this address can be registered, open its verification link in this browser. A gym is created only after you finish setup." } as const;

function preserve(raw: Record<string, unknown> | null) {
  return Object.fromEntries(Object.entries(raw ?? {}).filter(([key, value]) => key !== "password" && typeof value === "string")
    .map(([key, value]) => [key, String(value).slice(0, 254)]));
}

export async function startOwnerSignup(_state: OnboardingState, form: FormData): Promise<OnboardingState> {
  const local = localOnboardingOrigins();
  if (!local) return unavailable;
  const raw = submittedOnboardingFields(form, Object.keys(ownerSignup.shape));
  const parsed = ownerSignup.safeParse(raw);
  if (!parsed.success) return { status: "error", message: "Enter a valid email ending in .test, a password, gym name, identifier, timezone and currency. Confirm the local test notice.", saved: preserve(raw) };
  const { email, password, ...draft } = parsed.data;
  try {
    const client = await createServerSupabaseClient({ writable: true });
    if ((await readVerifiedSession(client)).kind !== "missing") return unavailable;
    const { data, error } = await client.auth.signUp({
      email, password, options: { emailRedirectTo: local.app + "/auth/verify-owner", data: { owner_onboarding_draft: draft } },
    });
    if (data?.session) {
      await client.auth.signOut({ scope: "local" });
      return { status: "error", message: "The local Auth fixture must require email verification before sign-in." };
    }
    if (error?.status === 429) return { status: "error", message: "Too many registration attempts. Try again later.", saved: preserve(raw) };
    if (error && (error.status ?? 0) >= 500) return { ...unavailable, saved: preserve(raw) };
    return status;
  } catch {
    return { ...unavailable, saved: preserve(raw) };
  }
}

export async function finishOwnerSignup(_state: OnboardingState, form: FormData): Promise<OnboardingState> {
  if (!localOnboardingOrigins()) return unavailable;
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated" || !user.emailVerified) return { status: "error", message: "Verify your email before creating a workspace." };
  const raw = submittedOnboardingFields(form, Object.keys(ownerProfile.shape));
  const input = ownerProfile.safeParse(raw);
  if (!input.success) return { status: "error", message: "Check the gym details and confirm the local test notice.", saved: preserve(raw) };
  try {
    const { owner, displayName, slug, timezone, currency } = input.data;
    const { data, error } = await user.supabase.rpc("provision_verified_owner", {
      p_owner: owner, p_name: displayName, p_slug: slug, p_timezone: timezone, p_currency: currency, p_confirm: true,
    });
    if (error) return { ...unavailable, saved: preserve(raw) };
    if (data?.kind === "conflict") return { status: "error", message: "Your identity or the gym identifier needs review. Existing workspaces can be opened from your account.", saved: preserve(raw) };
    if (data?.kind !== "ready" || !z.uuid().safeParse(data.gym).success) return { ...unavailable, saved: preserve(raw) };
  } catch {
    return { ...unavailable, saved: preserve(raw) };
  }
  redirect("/account");
}
