"use server";

import { revalidatePath } from "next/cache";

import { accountProfileFields, accountProfileInput, accountProfileRow, type AccountProfileState } from "@/lib/auth/account-profile";
import { accountEmailChangeReturnUrl, accountEmailChangesEnabled } from "@/lib/auth/email-change";
import { emailChangeHasRecentProof, prepareAccountEmail } from "@/lib/auth/email-change-policy";
import type { AuthFormState } from "@/lib/auth/form-state";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";

const unavailable: AccountProfileState = { status: "error", message: "Could not save your profile. Reload the page and try again." };

const emailUnavailable: AuthFormState = { status: "error", message: "Could not request an email change. Check the address and try again later." };

export async function requestAccountEmailChange(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  if (!accountEmailChangesEnabled()) return emailUnavailable;
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated" || !user.emailVerified || !user.email) return emailUnavailable;
  if (form.getAll("email").length !== 1 || [...form.keys()].some(key => key !== "email" && !key.startsWith("$ACTION_"))) return emailUnavailable;
  const input = prepareAccountEmail(form.get("email"), user.email);
  if ("error" in input) return { status: "error", errors: { email: input.error } };

  const { supabase } = user;
  try {
    const claims = await supabase.auth.getClaims();
    if (claims.error || !claims.data) return emailUnavailable;
    const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assurance.error || !assurance.data?.nextLevel) return emailUnavailable;
    if (!emailChangeHasRecentProof(claims.data.claims, user.id, assurance.data.nextLevel, Date.now() / 1000)) {
      return { status: "error", message: "Sign in again and complete your enrolled MFA before changing your email." };
    }
    const result = await supabase.auth.updateUser({ email: input.email }, { emailRedirectTo: accountEmailChangeReturnUrl() });
    if (result.error || result.data.user?.id !== user.id || result.data.user.email?.toLowerCase() !== user.email.toLowerCase()) return emailUnavailable;
  } catch {
    return emailUnavailable;
  }
  return { status: "success", message: "Confirmation requested. Check both email addresses. Your current address stays in use until both confirmations are complete." };
}

export async function saveAccountProfile(_state: AccountProfileState, form: FormData): Promise<AccountProfileState> {
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated") return unavailable;

  const allowed = new Set(["fullName", "phone"]);
  if ([...form.keys()].some(key => !key.startsWith("$ACTION_") && !allowed.has(key))
    || [...allowed].some(key => form.getAll(key).length !== 1)) return unavailable;
  const parsed = accountProfileInput.safeParse({ fullName: form.get("fullName"), phone: form.get("phone") });
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    return { status: "error", fields: { fullName: fields.fullName?.[0], phone: fields.phone?.[0] } };
  }

  const { id, supabase } = user;
  const values = { full_name: parsed.data.fullName, phone: parsed.data.phone || null };
  try {
    const current = await supabase.from("profiles").select("id").eq("id", id).maybeSingle();
    if (current.error || (current.data && current.data.id !== id)) return unavailable;
    const write = current.data
      ? supabase.from("profiles").update(values).eq("id", id)
      : supabase.from("profiles").insert(values);
    const result = await write.select(accountProfileFields).single();
    const saved = accountProfileRow.safeParse(result.data);
    if (result.error || !saved.success || saved.data.id !== id) return unavailable;
  } catch {
    return unavailable;
  }

  revalidatePath("/profile");
  return { status: "saved", message: "Your profile was saved." };
}
