"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";

import { AuthActionButton } from "@/components/auth/auth-action-button";
import { FormField, authInputClassName } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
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

export function JoinTenantForm({ action, signedIn }: { action: Action; signedIn: boolean }) {
  const [token, setToken] = useState("");
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  useEffect(() => {
    if (!signedIn) return;
    const id = requestAnimationFrame(() => {
      const hash = window.location.hash.slice(1);
      if (/^[0-9a-f]{64}$/.test(hash)) {
        setToken(hash);
        window.history.replaceState(window.history.state, "", window.location.pathname);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [signedIn]);
  return <div className="space-y-4">
    <p className="type-label text-sage-deep">Studio invitation</p>
    <h2 className="text-3xl font-semibold">Join a gym</h2>
    {signedIn ? <form action={submit} aria-busy={pending} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <FormField label="Your name" name="name" required maxLength={150} disabled={pending} />
      {state.message ? <p role="alert" className="text-sm">{state.message}</p> : null}
      <AuthActionButton type="submit" disabled={pending || !token}>{pending ? "Joining…" : "Accept invitation"}</AuthActionButton>
      {!token ? <p className="text-sm text-muted-foreground">Open the original invitation link to continue.</p> : null}
    </form> : <>
      <p className="text-sm text-muted-foreground">Sign in with the verified email address the gym invited. Then reopen the original invitation link.</p>
      <Button asChild><Link href="/login">Sign in</Link></Button>
    </>}
  </div>;
}
