"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";

import { AuthActionButton } from "@/components/auth/auth-action-button";
import { FormField, authInputClassName } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { minimumNewPasswordLength } from "@/lib/auth/form-state";
import type { OnboardingState } from "@/lib/auth/onboarding-model";

type Action = (previous: OnboardingState, form: FormData) => Promise<OnboardingState>;
export function TenantInvitationForm({ action, mode, member, preset }: {
  action: Action; mode: "issue" | "resend" | "revoke"; member?: { id: string; label: string }; preset?: "trainer" | "member";
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  return <form action={submit} aria-busy={pending} className="min-w-0">
    <fieldset className="min-w-0 space-y-3" disabled={pending}>
      {mode === "issue" ? <>
        <FormField label="Invitation email" name="email" type="email" required maxLength={254} hint="Use a synthetic example.test address." />
        {member ? <>
          <input type="hidden" name="role" value="member" />
          <input type="hidden" name="member" value={member.id} />
          <p className="text-sm font-semibold">Link to {member.label}</p>
        </> : <>
          <label className="block text-sm font-bold">Tenant role
            <select name="role" defaultValue={preset ?? "trainer"} className={authInputClassName + " mt-1"}><option value="trainer">Trainer</option><option value="member">Member</option></select>
          </label>
          <p className="text-sm text-muted-foreground">To link an existing walk-in record, start the invitation from that member’s profile.</p>
        </>}
      </> : mode === "revoke" ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required />Confirm revoke</label> : null}
      <Button type="submit" size={mode === "issue" ? "default" : "sm"} variant={mode === "issue" ? "primary" : "secondary"}>
        {pending ? "Working…" : mode === "issue" ? "Issue invitation" : mode === "resend" ? "Resend" : "Revoke"}
      </Button>
    </fieldset>
    {state.message ? <p className="mt-2 text-sm" role={state.status === "error" ? "alert" : "status"}>{state.message}</p> : null}
  </form>;
}

export function JoinTenantForm({ action, signup, signedIn, verificationFailed }: {
  action: Action; signup: Action; signedIn: boolean; verificationFailed: boolean;
}) {
  const [token, setToken] = useState("");
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  const [registration, register, registering] = useActionState(signup, { status: "idle" });
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const hash = window.location.hash.slice(1);
      if (/^[0-9a-f]{64}$/.test(hash)) {
        setToken(hash);
        window.history.replaceState(window.history.state, "", window.location.pathname);
      }
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return <div className="space-y-4">
    <p className="type-label text-sage-deep">Studio invitation</p>
    <h2 className="text-3xl font-semibold">Join a gym</h2>
    {verificationFailed ? <p className="text-sm text-muted-foreground" role="alert">
      Verification could not finish. Use the original invitation and the same browser, or sign in with the invited email.
    </p> : null}
    {signedIn ? <form action={submit} aria-busy={pending} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <FormField label="Your name" name="name" required maxLength={150} disabled={pending} />
      {state.message ? <p role="alert" className="text-sm">{state.message}</p> : null}
      <AuthActionButton type="submit" disabled={pending || !token}>{pending ? "Joining…" : "Accept invitation"}</AuthActionButton>
      {!token ? <p className="text-sm text-muted-foreground">Open the original invitation link to continue.</p> : null}
    </form> : <>
      <form action={register} aria-busy={registering} className="space-y-3">
        <input type="hidden" name="token" value={token} />
        <FormField label="Your name" name="name" required maxLength={150} disabled={registering} />
        <FormField label="Invited email address" name="email" type="email" autoComplete="email" maxLength={254} required disabled={registering} />
        <FormField label="Password" name="password" type="password" autoComplete="new-password" minLength={minimumNewPasswordLength} maxLength={128} required disabled={registering} />
        <AuthActionButton type="submit" disabled={registering || !token}>{registering ? "Requesting verification…" : "Create invited account"}</AuthActionButton>
        {registration.message ? <p role={registration.status === "error" ? "alert" : "status"} className="text-sm">{registration.message}</p> : null}
      </form>
      {!token ? <p className="text-sm text-muted-foreground">Open the original invitation link to continue.</p> : null}
      <Button asChild variant="secondary"><Link href="/login">Sign in to an existing account</Link></Button>
    </>}
  </div>;
}
