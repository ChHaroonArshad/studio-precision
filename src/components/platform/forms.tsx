"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { initialPlatformForm, platformFieldClass as fieldClass, type PlatformFormState } from "@/lib/platform/model";

type Action = (state: PlatformFormState, form: FormData) => Promise<PlatformFormState>;
type FieldProps = {
  name: string;
  label: string;
  id: string;
  error?: string;
  placeholder?: string;
  defaultValue?: string;
  type?: "text" | "email";
  autoComplete?: string;
  maxLength?: number;
};

function Field({ name, label, id, error, placeholder, defaultValue, type = "text", autoComplete, maxLength }: FieldProps) {
  return <div className="grid min-w-0 gap-1.5">
    <label htmlFor={id} className="text-sm font-bold">{label}</label>
    <input id={id} name={name} className={fieldClass} type={type} required maxLength={maxLength}
      defaultValue={defaultValue} placeholder={placeholder} autoComplete={autoComplete}
      aria-invalid={error ? true : undefined} aria-describedby={error ? id + "-error" : undefined} />
    {error ? <p id={id + "-error"} className="text-xs font-semibold text-danger">{error}</p> : null}
  </div>;
}

function Feedback({ state }: { state: PlatformFormState }) {
  if (!state.message) return null;
  return <p role={state.status === "error" ? "alert" : "status"}
    className={state.status === "error"
      ? "rounded-lg border border-danger/35 bg-surface-raised p-3 text-sm font-semibold text-danger"
      : "rounded-lg bg-sage-soft p-3 text-sm font-semibold text-sage-deep"}>{state.message}</p>;
}

export function ProvisionForm({ action, request }: { action: Action; request: string }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  const errors = state.fields ?? {};
  const values = state.values ?? {};
  return <form action={submit} className="grid gap-4" aria-busy={pending}>
    <input type="hidden" name="request" value={request} />
    <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
      <legend className="sr-only">Initial gym and administrator settings</legend>
      <Field label="Gym name" id="provision-name" name="displayName" error={errors.displayName} defaultValue={values.displayName} maxLength={200} />
      <Field label="Gym identifier" id="provision-slug" name="slug" error={errors.slug} defaultValue={values.slug} placeholder="aster-studio" maxLength={80} />
      <Field label="Timezone" id="provision-timezone" name="timezone" error={errors.timezone} defaultValue={values.timezone} placeholder="Asia/Karachi" maxLength={100} />
      <Field label="Currency code" id="provision-currency" name="currency" error={errors.currency} defaultValue={values.currency} placeholder="PKR" maxLength={3} />
      <Field label="First Gym Admin email" id="provision-email" name="email" error={errors.email} defaultValue={values.email} autoComplete="off" type="email" maxLength={254} />
      <label className="grid min-w-0 gap-1.5 text-sm font-bold">Status after acceptance
        <select name="state" className={fieldClass} defaultValue={values.state}><option value="active">Activate the gym</option><option value="suspended">Keep suspended</option></select>
      </label>
    </fieldset>
    <p className="text-xs leading-relaxed text-muted-foreground">The gym stays inaccessible until the invited Admin accepts. Opening hours start closed. The Gym Admin can configure them in Gym Settings.</p>
    <Feedback state={state} />
    <Button type="submit" disabled={pending} className="w-fit">{pending ? "Preparing gym…" : "Prepare gym and invitation"}</Button>
  </form>;
}

export function StatusForm({ action, enable }: { action: Action; enable: boolean }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  return <form action={submit} className="mt-3 grid gap-3" aria-busy={pending}>
    <p className="text-sm text-muted-foreground">{enable
      ? "Restoring the gym lets eligible staff and members access their workspaces again."
      : "Suspending the gym blocks its Gym Admins, Trainers, and Members. Existing records are preserved."}</p>
    <label className="grid min-w-0 gap-1.5 text-sm font-bold">Reason
      <select className={fieldClass} name="reason" disabled={pending} defaultValue={enable ? "access_restored" : "client_request"}>
        <option value="client_request">Client request</option><option value="policy_review">Policy review</option>
        {enable ? <option value="access_restored">Access restored</option> : null}
      </select>
    </label>
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input type="checkbox" className="size-4 accent-sage-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
        name="confirm" value="yes" disabled={pending} required />Confirm this change
    </label>
    <Feedback state={state} />
    <Button type="submit" className="w-fit" disabled={pending}>{pending ? "Saving…" : enable ? "Restore this gym" : "Suspend this gym"}</Button>
  </form>;
}

export function AccountAccessForm({action,restore,application=false}:{action:Action;restore:boolean;application?:boolean}) {
  const [state,submit,pending]=useActionState(action,initialPlatformForm);
  const scope=application?"application":"gym";
  return <form action={submit} aria-busy={pending} className="mt-3 grid gap-2">
    <p className="text-xs text-muted-foreground">{restore
      ? application?"Restoration makes existing eligible gym access available again. Gym-level holds still apply.":"Restoring access does not recreate ended Trainer assignments or cancelled class bookings."
      : application?"This blocks Studio Precision access in all gyms. Memberships, past records and financial obligations are preserved."
        :"This suspends access in this gym. Existing revocation rules end Trainer assignments and release future class seats when applicable."}</p>
    {restore ? <input type="hidden" name="reason" value="access_restored"/> :
      <label className="grid gap-1.5 text-sm font-bold">Reason<select name="reason" className={fieldClass} disabled={pending}>
        <option value="client_request">Client request</option><option value="policy_review">Policy review</option>
      </select></label>}
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input name="confirm" type="checkbox" value="yes" required disabled={pending} className="size-4 accent-sage-deep"/>Confirm this {scope} access change
    </label>
    <Feedback state={state}/>
    <Button type="submit" className="w-fit" disabled={pending} variant="secondary">
      {pending?"Saving…":`${restore?"Restore":"Suspend"} ${scope} access`}
    </Button>
  </form>;
}

export function SupportNoteForm({action}:{action:Action}) {
  const [state,submit,pending]=useActionState(action,initialPlatformForm);
  return <form action={submit} className="space-y-3" aria-busy={pending}>
    <label className="grid gap-1.5 text-sm font-bold">Operational support note
      <textarea name="body" className={fieldClass} rows={3} maxLength={1200} required disabled={pending} />
    </label>
    <p className="text-xs text-muted-foreground">Use the minimum operational detail. Keep medical, payment and credential information out of platform notes.</p>
    <Feedback state={state}/><Button type="submit" disabled={pending||state.status==="success"}>{pending?"Saving…":"Add support note"}</Button>
  </form>;
}

export function InvitationForm({ action, request, id, email }: { action: Action; request: string; id: string; email?: string }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  return <form action={submit} className="mt-3 grid gap-3" aria-busy={pending}>
    <input name="request" type="hidden" value={request} />
    <fieldset disabled={pending} className="min-w-0">
      <legend className="sr-only">Invitation recipient</legend>
      <Field name="email" label="Recipient email" id={id} type="email" maxLength={254} defaultValue={email} error={state.fields?.email} />
    </fieldset>
    <Feedback state={state} />
    <Button type="submit" variant="secondary" className="w-fit" disabled={pending}>{pending ? "Preparing link…" : "Prepare new invitation"}</Button>
  </form>;
}

export function CancelInvitationForm({ action }: { action: Action }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  return <form action={submit} className="mt-3 grid gap-3" aria-busy={pending}>
    <p className="text-xs text-muted-foreground">The existing link stops working immediately.</p>
    <Feedback state={state} />
    <Button type="submit" variant="secondary" disabled={pending} className="w-fit">{pending ? "Cancelling…" : "Confirm cancellation"}</Button>
  </form>;
}

export function AcceptInvitationForm({ action }: { action: Action }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  return <form action={submit} className="grid gap-4" aria-busy={pending}>
    <fieldset disabled={pending} className="min-w-0">
      <legend className="sr-only">Administrator name</legend>
      <Field name="displayName" label="Your full name" id="invite-name" maxLength={200} autoComplete="name" error={state.fields?.displayName} />
    </fieldset>
    <Feedback state={state} />
    <Button type="submit" className="w-fit" disabled={pending}>{pending ? "Accepting invitation…" : "Accept invitation"}</Button>
  </form>;
}

export function InvitationCodeForm({ action }: { action: Action }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  return <form action={submit} className="grid gap-4" aria-busy={pending}>
    <fieldset disabled={pending} className="grid min-w-0 gap-3">
      <legend className="sr-only">Information from your Auth invitation email</legend>
      <Field name="email" label="Email address" id="invite-auth-email" type="email" maxLength={254} autoComplete="email" />
      <label htmlFor="invite-auth-code" className="grid max-w-xs gap-1.5 text-sm font-bold">Email verification code
        <input id="invite-auth-code" name="code" required inputMode="numeric" autoComplete="one-time-code"
          maxLength={10} pattern="[0-9]{6,10}" className={fieldClass + " tracking-widest tabular-nums"} />
      </label>
    </fieldset>
    <Feedback state={state} />
    <Button type="submit" className="w-fit" disabled={pending}>{pending ? "Verifying…" : "Verify email code"}</Button>
  </form>;
}

export function MfaForm({ action }: { action: Action }) {
  const [state, submit, pending] = useActionState(action, initialPlatformForm);
  return <form action={submit} className="grid gap-4" aria-busy={pending}>
    <label className="grid max-w-xs gap-1.5 text-sm font-bold">Authenticator code
      <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}"
        className={fieldClass + " font-bold tracking-[0.25em] tabular-nums"} aria-invalid={state.fields?.code ? true : undefined} disabled={pending} />
    </label>
    <Feedback state={state} />
    <Button type="submit" className="w-fit" disabled={pending}>{pending ? "Verifying…" : "Verify security code"}</Button>
  </form>;
}
