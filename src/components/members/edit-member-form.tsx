"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";

import type { EditMemberState } from "@/app/(portal)/gyms/[gymId]/admin/members/[memberId]/actions";
import { FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";

export function EditMemberForm({ action, currentName, profileHref, permalink }: {
  action: (previous: EditMemberState, formData: FormData) => Promise<EditMemberState>;
  currentName: string;
  profileHref: string;
  permalink: string;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" }, permalink);
  const [name, setName] = useState(state.status === "error" ? state.value ?? currentName : currentName);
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
    return (
      <section className="space-y-4" aria-labelledby="member-name-updated">
        <div role="status">
          <h2 className="type-section-title text-foreground" id="member-name-updated" ref={confirmation} tabIndex={-1}>Member name updated</h2>
        </div>
        <Button asChild variant="secondary"><Link href={profileHref} prefetch={false}>Done</Link></Button>
      </section>
    );
  }

  const error = state.status === "error" && !pending ? state : undefined;
  return (
    <form action={formAction} aria-busy={pending} className="max-w-lg space-y-5" onSubmit={handleSubmit} ref={form}>
      <h2 className="type-section-title text-foreground">Edit full name</h2>
      {error?.message ? (
        <p className="rounded-md border border-border bg-background/60 p-3 text-sm font-semibold text-foreground" data-form-error role="alert" tabIndex={-1}>
          {error.message}
        </p>
      ) : null}
      <FormField disabled={pending} error={error?.fieldError} id="member-full-name" label="Full name" name="fullName"
        onChange={(event) => setName(event.target.value)} required value={name} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} size="lg" type="submit">{pending ? "Saving…" : "Save name"}</Button>
        {pending ? <span className="sr-only" role="status">Saving member name.</span> : (
          <Button asChild size="lg" variant="secondary"><Link href={profileHref} prefetch={false}>Cancel</Link></Button>
        )}
      </div>
    </form>
  );
}
