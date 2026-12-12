"use client";

import { useActionState } from "react";
import Link from "next/link";

import { AuthActionButton } from "@/components/auth/auth-action-button";
import { FormField } from "@/components/auth/form-field";
import type { OnboardingState } from "@/lib/auth/onboarding-model";

export function OwnerOnboardingForm({ action, draft, setup = false }: {
  action: (previous: OnboardingState, form: FormData) => Promise<OnboardingState>;
  draft?: Record<string, string>;
  setup?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  const values = state.saved ?? draft ?? {};
  return <div className="space-y-5">
    <div>
      <p className="type-label text-sage-deep">Local owner onboarding</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">{setup ? "Create your workspace" : "Register your gym"}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{setup ? "Review the gym details for your verified account." : "Verify your email before setting up a gym. Use synthetic information in this environment."}</p>
    </div>
    {state.message ? <p role={state.status === "error" ? "alert" : "status"} className="rounded-md bg-surface-muted p-3 text-sm">{state.message}</p> : null}
    {state.status !== "success" ? <form action={submit} aria-busy={pending}>
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        {!setup ? <>
          <FormField label="Email address" name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={values.email}
            hint="Use a synthetic address ending in .test." />
          <FormField label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
        </> : null}
        <FormField label="Owner name" name="owner" required maxLength={150} defaultValue={values.owner} />
        <FormField label="Gym name" name="displayName" required maxLength={200} defaultValue={values.displayName} />
        <FormField label="Gym identifier" name="slug" hint="Use lowercase letters, numbers and hyphens." required maxLength={80} defaultValue={values.slug} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="IANA timezone" name="timezone" placeholder="Asia/Karachi" required defaultValue={values.timezone} />
          <FormField label="Currency code" name="currency" placeholder="USD" required maxLength={3} defaultValue={values.currency} />
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required defaultChecked={values.confirm === "yes"} />
          I confirm that this workspace uses synthetic test data.</label>
        <AuthActionButton type="submit" disabled={pending}>{pending ? "Please wait…" : setup ? "Create gym" : "Send verification link"}</AuthActionButton>
      </fieldset>
    </form> : null}
    <Link href="/login" className="block rounded-sm text-sm font-bold text-sage-deep underline">Go to sign in</Link>
  </div>;
}
