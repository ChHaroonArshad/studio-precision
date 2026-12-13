"use client";

import { useActionState } from "react";
import { requestAccountEmailChange } from "@/app/(auth)/profile/actions";
import { AuthActionButton } from "@/components/auth/auth-action-button";
import { AuthFormNotice } from "@/components/auth/auth-form-notice";
import { FormField } from "@/components/auth/form-field";
import { initialAuthFormState } from "@/lib/auth/form-state";

export function AccountEmailChangeForm() {
  const [state, submit, pending] = useActionState(requestAccountEmailChange, initialAuthFormState);
  return <section aria-labelledby="account-email-heading" className="space-y-3 border-t border-border pt-5">
    <h2 id="account-email-heading" className="text-base font-bold">Change sign-in email</h2>
    <form action={submit} aria-busy={pending} className="space-y-4">
      <FormField label="New email address" type="email" name="email" autoComplete="email" maxLength={254}
        required disabled={pending} error={state.errors?.email} hint="You need access to both email addresses to confirm the change." />
      <AuthActionButton type="submit" disabled={pending || state.status === "success"}>{pending ? "Requesting confirmation…" : "Request email change"}</AuthActionButton>
      <AuthFormNotice error={state.status === "error"} message={state.message} />
    </form>
  </section>;
}
