"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import type { CreatePlanState, CreatePlanValues, PlanStatusState } from "@/app/(portal)/gyms/[gymId]/admin/membership-plans/actions";
import { authInputClassName, FormField } from "@/components/auth/form-field";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { motion, useReducedMotion } from "motion/react";
import { maxPlanPriceMinor, planDurations, formatPlanPrice, type PlanStatus } from "@/lib/membership-plans/catalogue";
import { studioEase, studioMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type CatalogueAction<State> = (previous: State, data: FormData) => Promise<State>;
type CreatePlanFormProps = {
  action: CatalogueAction<CreatePlanState>;
  currency: string;
  digits: number;
  permalink: string;
};

function PlanField({ name, label, error, children }: { name: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="mb-2 block text-sm font-bold text-foreground" htmlFor={name}>{label}</label>
      {children}
      {error ? <p className="mt-1.5 text-sm font-semibold text-danger" id={name + "-error"}>{error}</p> : null}
    </div>
  );
}

export function CreatePlanForm(props: CreatePlanFormProps) {
  const [attempt, setAttempt] = useState(0);
  return <PlanCreationFields {...props} focusOnMount={attempt > 0} key={attempt} onStartOver={() => setAttempt(attempt + 1)} />;
}

function PlanCreationFields({ action, currency, digits, permalink, focusOnMount, onStartOver }: CreatePlanFormProps & {
  focusOnMount: boolean;
  onStartOver: () => void;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const [enteredValues, setDraft] = useState<CreatePlanValues>(() => {
    const submitted = state.status === "error" ? state.values : undefined;
    return submitted?.reviewedCurrency === currency ? submitted : {
      name: "", description: "", benefits: "", duration: "1", customMonths: "", price: "", reviewedCurrency: currency, status: "active",
    };
  });
  // Retain the form and its feedback when the gym currency changes, but require a new price.
  const draft = enteredValues.reviewedCurrency === currency ? enteredValues : { ...enteredValues, price: "", reviewedCurrency: currency };
  const form = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const submitted = useRef(false);

  useEffect(() => {
    if (focusOnMount) form.current?.querySelector<HTMLInputElement>("#name")?.focus();
  }, [focusOnMount]);

  useEffect(() => {
    submitted.current = false;
    if (state.status === "success") feedback.current?.focus();
    if (state.status === "error") {
      (form.current?.querySelector<HTMLElement>("[aria-invalid='true']") ?? feedback.current)?.focus();
    }
  }, [state]);

  function submit(event: FormEvent<HTMLFormElement>) {
    if (submitted.current || pending) {
      event.preventDefault();
      return;
    }
    submitted.current = true;
  }

  if (state.status === "success") return (
    <div className="space-y-4">
      <OperationNotice ref={feedback} tone="success" tabIndex={-1}>{state.message}</OperationNotice>
      <Button asChild variant="secondary">
        <a href={permalink} onClick={(event) => { event.preventDefault(); onStartOver(); }}>Create another plan</a>
      </Button>
    </div>
  );

  const error = state.status === "error" && !pending ? state : undefined;
  const priceHint = digits === 0 ? "Enter a positive whole amount." : `Enter a positive price with up to ${digits} decimal places.`;
  function control(field: "duration" | "status" | "description" | "benefits") {
    return {
      "aria-describedby": error?.errors?.[field] ? field + "-error" : undefined,
      "aria-invalid": Boolean(error?.errors?.[field]),
      className: cn(authInputClassName, "border-border", error?.errors?.[field] && "border-danger focus:border-danger focus:ring-danger-soft"),
      id: field,
      name: field,
      value: draft[field],
    };
  }

  return (
    <form action={dispatch} aria-busy={pending} className="space-y-4" noValidate onSubmit={submit} ref={form}>
      <input name="reviewedCurrency" type="hidden" value={draft.reviewedCurrency} />
      {error ? <OperationNotice ref={feedback} tone="error" tabIndex={-1}>{error.message}</OperationNotice> : null}
      <fieldset className="min-w-0 space-y-4" disabled={pending}>
        <FormField label="Plan name" name="name" error={error?.errors?.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} />
        <PlanField error={error?.errors?.description} label="Description (optional)" name="description">
          <textarea {...control("description")} className={cn(control("description").className, "h-auto min-h-20 resize-y py-3")}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })} rows={2} />
        </PlanField>
        <PlanField error={error?.errors?.benefits} label="Purchased benefits (optional)" name="benefits">
          <textarea {...control("benefits")} className={cn(control("benefits").className, "h-auto min-h-20 resize-y py-3")}
            onChange={(event) => setDraft({ ...draft, benefits: event.target.value })} rows={3}
            aria-describedby={error?.errors?.benefits ? "benefits-error benefits-hint" : "benefits-hint"} />
          <p id="benefits-hint" className="mt-1 text-xs text-muted-foreground">One benefit per line. Each new membership saves a copy.</p>
        </PlanField>
        <div className="space-y-4 rounded-xl border border-border bg-[#f8f6ef] p-3.5 sm:p-4">
        <PlanField error={error?.errors?.duration} label="Duration" name="duration">
          <select {...control("duration")} onChange={(event) => setDraft({ ...draft, duration: event.target.value })} required>
            <option disabled value="">Select a duration</option>
            {planDurations.map(({ months, label }) => <option key={months} value={months}>{label} · {months} {months === 1 ? "month" : "months"}</option>)}
            <option value="custom">Custom duration</option>
          </select>
        </PlanField>
        {draft.duration === "custom" ? <OperationReveal><FormField error={error?.errors?.customMonths} hint="1 to 60 whole months." inputMode="numeric" label="Custom months" name="customMonths"
          onChange={(event) => setDraft({ ...draft, customMonths: event.target.value })} required value={draft.customMonths} /></OperationReveal> : null}
        <FormField error={error?.errors?.price} hint={`${priceHint} Maximum ${formatPlanPrice(String(maxPlanPriceMinor), currency, digits)}.`}
          inputMode={digits === 0 ? "numeric" : "decimal"} label={`Plan price (${currency})`} name="price"
          onChange={(event) => setDraft({ ...draft, price: event.target.value })} required value={draft.price} />
        </div>
        <PlanField error={error?.errors?.status} label="Initial status" name="status">
          <select {...control("status")} onChange={(event) => setDraft({ ...draft, status: event.target.value })} required>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </PlanField>
      </fieldset>
      <OperationSubmit pending={pending}>Create plan</OperationSubmit>
    </form>
  );
}

export function PlanStatusForm({ action, name, status, permalink }: {
  action: CatalogueAction<PlanStatusState>; name: string; status: PlanStatus; permalink: string;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const reduced = useReducedMotion();
  const actionLabel = status === "active" ? "Deactivate" : "Reactivate";
  return (
    <form action={dispatch} aria-busy={pending} className="space-y-2">
      {/* // MOTION: Add brief hover and press feedback to plan status controls without shifting surrounding content. */}
      <motion.span className="inline-flex" tabIndex={-1} transition={{ duration: studioMotion.fast, ease: studioEase }}
        whileHover={reduced || pending ? undefined : { y: -1 }} whileTap={reduced || pending ? undefined : { scale: 0.98 }}>
      <Button aria-label={actionLabel + " " + name} className="min-h-10" disabled={pending} type="submit" variant={status === "active" ? "secondary" : "primary"}>
        {pending ? "Updating…" : actionLabel}
      </Button>
      </motion.span>
      {!pending && state.status !== "idle" ? (
        <OperationNotice tone={state.status === "error" ? "error" : "success"}>{state.message}</OperationNotice>
      ) : null}
    </form>
  );
}
