"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";

import type { AddMemberState } from "@/app/(portal)/gyms/[gymId]/admin/members/actions";
import { FormField } from "@/components/auth/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { membersDirectoryHref } from "@/lib/members/directory-filters";

type AddMemberFormProps = {
  action: (previous: AddMemberState, formData: FormData) => Promise<AddMemberState>;
  directoryHref: string;
  gymId: string;
  permalink: string;
};

export function AddMemberForm({ action, directoryHref, gymId, permalink }: AddMemberFormProps) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" }, permalink);
  const [fullName, setFullName] = useState(state.status === "error" ? state.values?.fullName ?? "" : "");
  const [memberNumber, setMemberNumber] = useState(state.status === "error" ? state.values?.memberNumber ?? "" : "");
  const submitted = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    submitted.current = false;
    if (state.status === "success") confirmation.current?.focus();
    if (state.status === "error") {
      const target = form.current?.querySelector<HTMLElement>("[aria-invalid='true']")
        ?? form.current?.querySelector<HTMLElement>("[data-form-error]");
      target?.focus();
    }
  }, [state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || submitted.current) {
      event.preventDefault();
      return;
    }
    submitted.current = true;
  }

  if (state.status === "success") {
    const { member } = state;
    const findHref = membersDirectoryHref(gymId, { search: member.member_number, status: "active", page: 1 });
    return (
      <section aria-labelledby="member-added-title" className="space-y-4">
        <div role="status">
          <h2 className="type-section-title text-foreground" id="member-added-title" ref={confirmation} tabIndex={-1}>Member added</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{member.full_name}</span>
            <span className="tabular-nums [overflow-wrap:anywhere]">{member.member_number}</span>
            <Badge variant="sage">Active</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link href={findHref} prefetch={false}>Find in directory</Link></Button>
          <Button asChild variant="secondary"><Link href={directoryHref} prefetch={false}>Done</Link></Button>
        </div>
      </section>
    );
  }

  const result = state.status === "error" && !pending ? state : undefined;
  return (
    <form action={formAction} aria-busy={pending} className="space-y-5" onSubmit={handleSubmit} ref={form}>
      <div>
        <h2 className="type-section-title text-foreground">Add member</h2>
        <p className="mt-2 text-sm text-muted-foreground">Add a walk-in member to this gym.</p>
      </div>
      {result?.message ? (
        <p className="rounded-md border border-border bg-background/60 p-3 text-sm font-semibold text-foreground" data-form-error role="alert" tabIndex={-1}>
          {result.message}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField disabled={pending} error={result?.errors?.fullName} label="Full name" name="fullName"
          onChange={(event) => setFullName(event.target.value)} required value={fullName} />
        <FormField disabled={pending} error={result?.errors?.memberNumber} label="Member number" name="memberNumber"
          onChange={(event) => setMemberNumber(event.target.value)} required value={memberNumber} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} size="lg" type="submit">{pending ? "Saving…" : "Save member"}</Button>
        {pending ? <span className="sr-only" role="status">Saving member.</span> : (
          <Button asChild size="lg" variant="secondary"><Link href={directoryHref} prefetch={false}>Cancel</Link></Button>
        )}
      </div>
    </form>
  );
}
