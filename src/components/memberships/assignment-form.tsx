"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarRange, Check, Ticket } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { FormField } from "@/components/auth/form-field";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate, isCalendarDate, membershipEndDate } from "@/lib/memberships/dates";
import type { AssignmentPlanOption } from "@/lib/memberships/read";
import { studioEase, studioMotion } from "@/lib/motion";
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
  const reduced = useReducedMotion();
  const submitted = state.status === "error" ? state.values : undefined;
  const [planId, setPlanId] = useState(submitted?.planId ?? "");
  const [start, setStart] = useState(submitted?.startsOn ?? (earliest && earliest > today ? earliest : today));
  const form = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    sending.current = false;
    if (state.status === "error") {
      const invalidControl = state.errors?.planId ? "input[name='planId']" : "[aria-invalid='true']";
      (form.current?.querySelector<HTMLElement>(invalidControl) ?? feedback.current)?.focus();
    }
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
      <OperationNotice ref={feedback} tone="success" tabIndex={-1}>{state.message}</OperationNotice>
      <Button asChild variant="secondary"><a href={profileHref + "#memberships"}>Done</a></Button>
    </div>
  );
  if (state.status === "error" && state.stale) return (
    <div className="space-y-3">
      <OperationNotice ref={feedback} tone="error" tabIndex={-1}>{state.message}</OperationNotice>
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
      {showError ? <OperationNotice ref={feedback} tone="error" tabIndex={-1}>{error.message}</OperationNotice> : null}
      <fieldset className="min-w-0 space-y-4" disabled={pending}>
        <fieldset className="min-w-0" id="planId">
          <legend className="mb-2.5 text-sm font-bold">Active plan</legend>
          <div className="grid min-w-0 gap-2.5 min-[550px]:grid-cols-2 lg:[grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr))]">
            {plans.map((option) => (
              <div className="relative min-w-0" key={option.id}>
                <input aria-describedby={planError ? "planId-error" : undefined}
                  checked={option.id === planId} className="peer sr-only" id={"plan-" + option.id} name="planId"
                  onChange={() => setPlanId(option.id)} required type="radio" value={option.id} />
                <label className="motion-control flex h-full min-h-20 cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface p-3.5 transition-[background-color,border-color,box-shadow] hover:border-sage peer-checked:border-sage-deep peer-checked:bg-sage-soft/65 peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sage-deep peer-disabled:cursor-default" htmlFor={"plan-" + option.id}>
                  {/* // MOTION: Lift the selection icon slightly when the radio is checked. The card and focus ring stay in place. */}
                  <motion.span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-sage-soft text-sage-deep"
                    animate={{ y: !reduced && option.id === planId && !pending ? -2 : 0 }} initial={false}
                    transition={{ duration: reduced ? 0 : studioMotion.fast, ease: studioEase }}>
                    {option.id === planId ? <Check aria-hidden="true" className="size-4" /> : <Ticket aria-hidden="true" className="size-4" />}
                  </motion.span>
                  <span className="min-w-0">
                    <span className="block text-sm leading-snug font-bold [overflow-wrap:anywhere]">{option.name}</span>
                    <span className="mt-1.5 block text-xs text-muted-foreground">{option.duration_months} {option.duration_months === 1 ? "month" : "months"}</span>
                    <span className="type-number mt-1 block text-sm font-extrabold text-sage-deep [overflow-wrap:anywhere]">{formatPlanPrice(option.price_minor, option.currency, option.currency_minor_digits)}</span>
                  </span>
                </label>
              </div>
            ))}
          </div>
          {planError ? <p className="mt-1.5 text-sm font-semibold text-danger" id="planId-error">{planError}</p> : null}
        </fieldset>
        <div className="grid min-w-0 items-start gap-3 rounded-xl border border-border bg-[#f8f6ee] p-3.5 sm:grid-cols-2 sm:p-5">
        <FormField error={startError} label="Start date"
          hint={earliest ? `On or after ${formatMembershipDate(earliest)}. Gym timezone ${timezone}.` : `Gym timezone ${timezone}.`}
          min={earliest ?? "0001-01-01"} max="9999-12-31" name="startsOn" onChange={(event) => setStart(event.target.value)}
          required type="date" value={start} />
        <div aria-live="polite" className="space-y-2 rounded-lg border border-gold/25 bg-surface-raised px-3.5 py-3 text-sm">
          <OperationReveal key={end ?? "unselected"}>
          <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-gold-deep"><CalendarRange aria-hidden="true" className="size-4" /> Expiry preview</p>
          {end ? <p><strong className="text-sage-deep">Expires on <time className="type-number" dateTime={end}>{formatMembershipDate(end)}</time></strong>. This date is the first day outside the term.</p>
            : <p className="text-muted-foreground">Choose a plan and start date to see the expiry.</p>}
          </OperationReveal>
          {backdated ? <p className="rounded-md bg-gold-soft/55 p-2"><strong>Backdated start.</strong> This term begins on <time dateTime={start}>{formatMembershipDate(start)}</time>,
            before today in the gym’s timezone.</p> : null}
          {leavesGap ? <p className="rounded-md bg-gold-soft/55 p-2"><strong>Gap in membership.</strong> Coverage ends on <time dateTime={earliest}>{formatMembershipDate(earliest)}</time>
            {" and resumes on "}<time dateTime={start}>{formatMembershipDate(start)}</time>.</p> : null}
        </div>
        </div>
      </fieldset>
      <p className="text-sm text-muted-foreground">Saving this membership does not record a payment.</p>
      <div className="flex flex-wrap gap-2">
        <OperationSubmit pending={pending}>{earliest ? "Renew membership" : "Assign membership"}</OperationSubmit>
        <Button asChild size="lg" variant="secondary"><a href={profileHref + "#memberships"}>Cancel</a></Button>
      </div>
    </form>
  );
}
