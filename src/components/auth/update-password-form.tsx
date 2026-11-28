"use client";

import { useActionState, useEffect, useRef } from "react";

import { updatePassword } from "@/app/(auth)/actions";
import { AuthActionButton } from "@/components/auth/auth-action-button";
import { AuthFormNotice } from "@/components/auth/auth-form-notice";
import { FormReveal } from "@/components/auth/form-reveal";
import { PasswordField } from "@/components/auth/password-field";
import { initialAuthFormState, minimumNewPasswordLength } from "@/lib/auth/form-state";

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, initialAuthFormState);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.errors) form.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [state]);

  return (
    <form action={action} aria-busy={pending} className="space-y-5" noValidate ref={form}>
      <FormReveal order={0}>
        <PasswordField
          autoComplete="new-password"
          error={state.errors?.password}
          label="New password"
          minLength={minimumNewPasswordLength}
          placeholder={"At least " + minimumNewPasswordLength + " characters"}
          required
        />
      </FormReveal>
      <FormReveal order={1}>
        <PasswordField
          autoComplete="new-password"
          error={state.errors?.confirmation}
          id="confirmation"
          label="Confirm new password"
          name="confirmation"
          required
        />
      </FormReveal>
      <FormReveal order={2}>
        <AuthActionButton className="w-full" disabled={pending} type="submit">
          {pending ? "Updating password…" : "Update password"}
        </AuthActionButton>
      </FormReveal>
      <AuthFormNotice error message={pending ? undefined : state.message} />
    </form>
  );
}
