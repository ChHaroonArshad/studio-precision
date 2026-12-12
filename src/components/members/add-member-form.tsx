"use client";

import Link from "next/link";
import { Check, UserRoundPlus } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";

import type { AddMemberState } from "@/app/(portal)/gyms/[gymId]/admin/members/actions";
import { FormField } from "@/components/auth/form-field";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { memberProfileHref, membersDirectoryHref, type DirectoryFilters } from "@/lib/members/directory-filters";

type AddMemberFormProps = {
  action: (previous: AddMemberState, formData: FormData) => Promise<AddMemberState>;
  directoryHref: string;
  gymId: string;
  permalink: string;
  intakeFilters?: DirectoryFilters;
};

export function AddMemberForm({ action, directoryHref, gymId, permalink, intakeFilters }: AddMemberFormProps) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" }, permalink);
  const [fullName, setFullName] = useState(state.status === "error" ? state.values?.fullName ?? "" : "");
  const [memberNumber, setMemberNumber] = useState(state.status === "error" ? state.values?.memberNumber ?? "" : "");
  const [email, setEmail] = useState(state.status === "error" ? state.values?.contactEmail ?? "" : "");
  const [phone, setPhone] = useState(state.status === "error" ? state.values?.contactPhone ?? "" : "");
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
    const profileHref = member.id ? memberProfileHref(gymId, member.id, intakeFilters) : undefined;
    return (
      <OperationReveal>
      <section aria-labelledby="member-added-title" className="space-y-4">
        <div role="status" className="rounded-xl border border-sage/30 bg-sage-soft/65 p-4 sm:p-5">
          <h2 className="flex items-center gap-2.5 rounded-md text-xl font-bold tracking-tight text-sage-deep focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sage-deep" id="member-added-title" ref={confirmation} tabIndex={-1}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full border border-sage/25 bg-surface-raised"><Check aria-hidden="true" className="size-4" /></span>Member added
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{member.full_name}</span>
            <span className="tabular-nums [overflow-wrap:anywhere]">{member.member_number}</span>
            <Badge variant="sage">Active</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link href={profileHref ?? findHref} prefetch={false}>{profileHref ? "Open member profile" : "Find in directory"}</Link></Button>
          {profileHref ? <Button asChild variant="secondary"><Link href={profileHref + (profileHref.includes("?") ? "&" : "?") + "membership=manage#membership-editor"} prefetch={false}>Assign membership</Link></Button> : null}
          <Button asChild variant="secondary"><Link href={directoryHref} prefetch={false}>{intakeFilters ? "Return to directory" : "Done"}</Link></Button>
          {intakeFilters ? <Button asChild variant="secondary"><a href={permalink}>Create another member</a></Button> : null}
        </div>
      </section>
      </OperationReveal>
    );
  }

  const result = state.status === "error" && !pending ? state : undefined;
  return (
    <form action={formAction} aria-busy={pending} className="space-y-5" onSubmit={handleSubmit} ref={form}>
      <PanelHeading title={intakeFilters ? "Member record" : "Add member"} detail={intakeFilters ? "Name and member number are required." : "Add a walk-in member to this gym."} icon={<UserRoundPlus aria-hidden="true" />} />
      {result?.message ? (
        <OperationNotice data-form-error tone="error" tabIndex={-1}>
          {result.message}
        </OperationNotice>
      ) : null}
      <fieldset className="min-w-0 rounded-xl border border-border bg-[#f8f6ef] px-3.5 pb-4 sm:px-5 sm:pb-5">
        <legend className="ml-1 px-2 text-sm font-bold text-sage-deep">Member details</legend>
        <div className="grid gap-x-5 gap-y-4 pt-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <FormField disabled={pending} error={result?.errors?.fullName} label="Full name" name="fullName"
            onChange={(event) => setFullName(event.target.value)} required value={fullName} />
          <FormField disabled={pending} error={result?.errors?.memberNumber} label="Member number" name="memberNumber"
            hint="Use the reference you want staff to search by." onChange={(event) => setMemberNumber(event.target.value)} required value={memberNumber} />
        </div>
      </fieldset>
      <fieldset className="min-w-0 rounded-xl border border-border px-3.5 pb-4 sm:px-5 sm:pb-5">
        <legend className="ml-1 px-2 text-sm font-bold text-sage-deep">Operational contact · optional</legend>
        <div className="grid gap-4 pt-2 sm:grid-cols-2">
          <FormField disabled={pending} error={result?.errors?.contactEmail} label="Email address" name="contactEmail"
            hint="Used by gym staff. It does not change sign-in details." autoComplete="off" inputMode="email" maxLength={254}
            onChange={(event) => setEmail(event.target.value)} value={email} />
          <FormField disabled={pending} error={result?.errors?.contactPhone} label="Phone number" name="contactPhone"
            inputMode="tel" autoComplete="off" maxLength={64} onChange={(event) => setPhone(event.target.value)} value={phone} />
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
        <OperationSubmit pending={pending}>Save member</OperationSubmit>
        {pending ? <span className="sr-only" role="status">Saving member.</span> : null}
        <Button asChild className={pending ? "invisible" : undefined} size="lg" variant="secondary">
          <Link href={directoryHref} prefetch={false}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
