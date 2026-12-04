"use server";

import { redirect } from "next/navigation";

import { validateEmail, validateNewPassword, validatePassword, type AuthFormState } from "@/lib/auth/form-state";
import { getRecoveryRedirectUrl } from "@/lib/auth/recovery-url";
import { readVerifiedSession } from "@/lib/auth/session";
import { clearServerAuthCookies, createServerSupabaseClient, signalBrowserSessionChange } from "@/lib/supabase/server";

const authUnavailable = "Authentication is temporarily unavailable. Please try again shortly.";
const recoveryRequested = "If an account exists for that address and can receive email, look for a reset link. Open it in this browser.";

function formText(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export async function signIn(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = formText(form, "email").trim();
  const password = formText(form, "password");
  const errors = { email: validateEmail(email), password: validatePassword(password) };
  if (errors.email || errors.password) return { status: "error", errors };

  try {
    const supabase = await createServerSupabaseClient({ writable: true });
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      if (error?.code === "invalid_credentials" || error?.code === "email_not_confirmed" || error?.code === "user_banned") {
        return { status: "error", message: "We couldn’t sign you in with that email and password." };
      }
      if (error?.status === 429) return { status: "error", message: "Too many sign-in attempts. Try again in a few minutes." };
      return { status: "error", message: authUnavailable };
    }
  } catch {
    return { status: "error", message: authUnavailable };
  }

  await signalBrowserSessionChange();
  redirect("/account");
}

export async function requestPasswordReset(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  const email = formText(form, "email").trim();
  const validationError = validateEmail(email);
  if (validationError) return { status: "error", errors: { email: validationError } };

  try {
    const redirectTo = getRecoveryRedirectUrl();
    const supabase = await createServerSupabaseClient({ writable: true });
    // Provider delivery and rate-limit errors can depend on whether the address exists.
    await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    return { status: "success", message: recoveryRequested };
  } catch {
    return { status: "error", message: "Password recovery is temporarily unavailable. Please try again shortly." };
  }
}

export async function updatePassword(_state: AuthFormState, form: FormData): Promise<AuthFormState> {
  const password = formText(form, "password");
  const errors = validateNewPassword(password, formText(form, "confirmation"));
  if (errors.password || errors.confirmation) return { status: "error", errors };

  try {
    const supabase = await createServerSupabaseClient({ writable: true });
    const session = await readVerifiedSession(supabase);
    if (session.kind === "unavailable") return { status: "error", message: authUnavailable };
    if (session.kind !== "recovery") {
      return { status: "error", message: "Your recovery session is no longer valid. Request a new reset link." };
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error?.code === "weak_password") return { status: "error", errors: { password: "Choose a stronger, unique password." } };
    if (error?.code === "same_password") return { status: "error", errors: { password: "Choose a password you haven’t just used." } };
    if (error) return { status: "error", message: "We couldn’t update your password. Try again or request a new reset link." };
  } catch {
    return { status: "error", message: authUnavailable };
  }

  await endLocalSession();
  redirect("/login?status=password-updated");
}

export async function signOut() {
  await endLocalSession();
  redirect("/login?status=signed-out");
}

async function endLocalSession() {
  try {
    const supabase = await createServerSupabaseClient({ writable: true });
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Still clear this browser's session if the provider is unavailable.
  }
  await clearServerAuthCookies();
}
