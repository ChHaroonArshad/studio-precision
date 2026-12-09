"use client";

import { useActionState, useState } from "react";

import { saveAccountProfile } from "@/app/(auth)/profile/actions";
import { AuthActionButton } from "@/components/auth/auth-action-button";
import { AuthFormNotice } from "@/components/auth/auth-form-notice";
import { FormField } from "@/components/auth/form-field";

export function AccountProfileForm({ fullName, phone }: { fullName: string; phone: string }) {
  const [state, action, pending] = useActionState(saveAccountProfile, { status: "idle" });
  const [nameValue, setNameValue] = useState(fullName);
  const [phoneValue, setPhoneValue] = useState(phone);
  return (
    <form action={action} className="space-y-5" aria-busy={pending}>
      <fieldset className="min-w-0 space-y-5" disabled={pending}>
        <FormField label="Display name" name="fullName" autoComplete="name" value={nameValue} onChange={event => setNameValue(event.target.value)}
          required maxLength={200} error={state.fields?.fullName} />
        <FormField label="Phone number" name="phone" autoComplete="tel" type="tel" value={phoneValue} onChange={event => setPhoneValue(event.target.value)}
          maxLength={40} error={state.fields?.phone} hint="Optional. Include a country code if needed." />
        <AuthActionButton type="submit" disabled={pending}>{pending ? "Saving…" : "Save profile"}</AuthActionButton>
      </fieldset>
      <AuthFormNotice error={state.status === "error"} message={state.message} />
    </form>
  );
}
