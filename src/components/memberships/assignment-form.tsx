"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";

import { authInputClassName, FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate, isCalendarDate, membershipEndDate } from "@/lib/memberships/dates";
import type { AssignmentPlanOption } from "@/lib/memberships/read";
import type { AssignmentState } from "@/app/(portal)/gyms/[gymId]/admin/members/[memberId]/membership-actions";

export function AssignmentForm({ action, plans, today, earliest, timezone, permalink, profileHref }: {
  action: (previous: AssignmentState, form: FormData) => Promise<AssignmentState>;
  plans: AssignmentPlanOption[];
  today: string;
  earliest: string | null;
  timezone: string;
  permalink: string;
  profileHref: string;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const submitted = state.status === "error" ? state.values : undefined;
  const [planId, setPlanId] = useState(submitted?.planId ?? "");
  const [start, setStart] = useState(submitted?.startsOn ?? (earliest && earliest > today ? earliest : today));
  const form = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    sending.current = false;
    if (state.status === "error") (form.current?.querySelector<HTMLElement>("[aria-invalid='true']") ?? feedback.current)?.focus();
    if (state.status === "success") feedback.current?.focus();
  }, [state]);

  function submit(event: FormEvent<HTMLFormElement>) {
    if (sending.current || pending) {
      event.preventDefault();
      return;
    }
    sending.current = true;
  }

  if (state.status === "success") return (
    <div className="space-y-3">
      <p className="font-semibold text-sage-deep" ref={feedback} role="status" tabIndex={-1}>{state.message}</p>
      <Button asChild variant="secondary"><a href={profileHref + "#memberships"}>Done</a></Button>
    </div>
  );
  if (state.status === "error" && state.stale) return (
    <div className="space-y-3">
      <p className="font-semibold text-danger" ref={feedback} role="alert" tabIndex={-1}>{state.message}</p>
      <Button asChild variant="secondary"><a href={profileHref + "#membership-history"}>Review membership history</a></Button>
    </div>
  );

  const error = state.status === "error" && !pending ? state : undefined;
  const planError = error?.values?.planId === planId ? error?.errors?.planId : undefined;
  const startError = error?.values?.startsOn === start ? error?.errors?.startsOn : undefined;
  const showError = error && (!error.errors || planError || startError);
  const plan = plans.find((option) => option.id === planId);
  const end = plan ? membershipEndDate(start, plan.duration_months) : null;
  const validStart = isCalendarDate(start);
  const backdated = validStart && start < today;
  const leavesGap = validStart && earliest !== null && start > earliest;
  return (
    <form action={dispatch} aria-busy={pending} className="space-y-4" noValidate onSubmit={submit} ref={form}>
      {showError ? <p className="rounded-md bg-danger-soft p-3 text-sm font-semibold text-danger" ref={feedback}
        role="alert" tabIndex={-1}>{error.message}</p> : null}
      <fieldset className="min-w-0 space-y-4" disabled={pending}>
        <div>
          <label className="mb-2 block text-sm font-bold" htmlFor="planId">Active plan</label>
          <select aria-describedby={planError ? "planId-error" : undefined}
            aria-invalid={Boolean(planError)} className={authInputClassName}
            id="planId" name="planId" onChange={(event) => setPlanId(event.target.value)} required value={planId}>
            <option value="">Choose a plan</option>
            {plans.map((option) => <option key={option.id} value={option.id}>
              {option.name} · {option.duration_months} {option.duration_months === 1 ? "month" : "months"} · {formatPlanPrice(option.price_minor, option.currency, option.currency_minor_digits)}
            </option>)}
          </select>
          {planError ? <p className="mt-1.5 text-sm font-semibold text-danger" id="planId-error">{planError}</p> : null}
        </div>
        <FormField error={startError} label="Start date"
          hint={earliest ? `On or after ${formatMembershipDate(earliest)}. Gym timezone ${timezone}.` : `Gym timezone ${timezone}.`}
          min={earliest ?? "0001-01-01"} max="9999-12-31" name="startsOn" onChange={(event) => setStart(event.target.value)}
          required type="date" value={start} />
        <div aria-live="polite" className="space-y-2 rounded-md border border-border bg-surface px-4 py-3 text-sm">
          {end ? <p><strong>Expires on <time dateTime={end}>{formatMembershipDate(end)}</time></strong>. This date is the first day outside the term.</p>
            : <p className="text-muted-foreground">Choose a plan and start date to see the expiry.</p>}
          {backdated ? <p><strong>Backdated start.</strong> This term begins on <time dateTime={start}>{formatMembershipDate(start)}</time>,
            before today in the gym’s timezone.</p> : null}
          {leavesGap ? <p><strong>Gap in membership.</strong> Coverage ends on <time dateTime={earliest}>{formatMembershipDate(earliest)}</time>
            {" and resumes on "}<time dateTime={start}>{formatMembershipDate(start)}</time>.</p> : null}
        </div>
      </fieldset>
      <p className="text-sm text-muted-foreground">Saving this membership does not record a payment.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} type="submit">{pending ? "Saving…" : earliest ? "Renew membership" : "Assign membership"}</Button>
        <Button asChild variant="secondary"><a href={profileHref + "#memberships"}>Cancel</a></Button>
      </div>
    </form>
  );
}
