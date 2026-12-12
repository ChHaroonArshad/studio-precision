"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";

import type { EditMemberContactState } from "@/app/(portal)/gyms/[gymId]/admin/members/[memberId]/actions";
import { FormField } from "@/components/auth/form-field";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import type { MemberContactFields } from "@/lib/members/contacts";

export function MemberContactForm({ action, values, permalink }: {
  action: (state: EditMemberContactState, data: FormData) => Promise<EditMemberContactState>;
  values: MemberContactFields;
  permalink: string;
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" }, permalink);
  const initial = state.status === "error" ? state.values ?? values : values;
  const [email, setEmail] = useState(initial.contactEmail);
  const [phone, setPhone] = useState(initial.contactPhone);
  const form = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const failure = state.status === "error" && !pending ? state : null;

  useEffect(() => {
    busy.current = false;
    if (state.status !== "error") return;
    const target = form.current?.querySelector<HTMLElement>("[aria-invalid='true'], [data-form-error]");
    target?.focus();
  }, [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || busy.current) return event.preventDefault();
    busy.current = true;
  }

  return <form ref={form} action={submit} onSubmit={onSubmit} aria-busy={pending} className="mt-4 space-y-4">
    {failure?.message ? <OperationNotice data-form-error tone="error" tabIndex={-1}>{failure.message}</OperationNotice> : null}
    <FormField name="contactEmail" label="Email address" inputMode="email" autoComplete="off" maxLength={254}
      error={failure?.errors?.contactEmail} value={email} onChange={event => setEmail(event.target.value)} disabled={pending} />
    <FormField name="contactPhone" label="Phone number" inputMode="tel" autoComplete="off" maxLength={64}
      error={failure?.errors?.contactPhone} value={phone} onChange={event => setPhone(event.target.value)} disabled={pending} />
    <OperationSubmit pending={pending}>Save contact</OperationSubmit>
    {state.status === "success" && !pending ? <p role="status" className="text-sm font-semibold text-sage-deep">Contact details saved.</p> : null}
  </form>;
}
