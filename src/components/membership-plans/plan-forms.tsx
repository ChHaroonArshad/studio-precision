"use client";

import { Check } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import type { CreatePlanState, CreatePlanValues, PlanStatusState } from "@/app/(portal)/gyms/[gymId]/admin/membership-plans/actions";
import { authInputClassName, FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import { maxPlanPriceMinor, planDurations, formatPlanPrice, type PlanStatus } from "@/lib/membership-plans/catalogue";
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
      name: "", description: "", duration: "1", customMonths: "", price: "", reviewedCurrency: currency, status: "active",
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
      <p className="flex items-center gap-2 text-sm font-bold text-sage-deep" ref={feedback} role="status" tabIndex={-1}>
        <Check aria-hidden="true" className="size-4" /> {state.message}
      </p>
      <Button asChild variant="secondary">
        <a href={permalink} onClick={(event) => { event.preventDefault(); onStartOver(); }}>Create another plan</a>
      </Button>
    </div>
  );

  const error = state.status === "error" && !pending ? state : undefined;
  const priceHint = digits === 0 ? "Enter a positive whole amount." : `Enter a positive price with up to ${digits} decimal places.`;
  function control(field: "duration" | "status" | "description") {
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
      {error ? <p className="rounded-md border border-danger/30 bg-danger-soft p-3 text-sm font-semibold text-danger" ref={feedback} role="alert" tabIndex={-1}>{error.message}</p> : null}
      <fieldset className="min-w-0 space-y-4" disabled={pending}>
        <FormField label="Plan name" name="name" error={error?.errors?.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required value={draft.name} />
        <PlanField error={error?.errors?.description} label="Description (optional)" name="description">
          <textarea {...control("description")} className={cn(control("description").className, "h-auto min-h-20 resize-y py-3")}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })} rows={2} />
        </PlanField>
        <PlanField error={error?.errors?.duration} label="Duration" name="duration">
          <select {...control("duration")} onChange={(event) => setDraft({ ...draft, duration: event.target.value })} required>
            <option disabled value="">Select a duration</option>
            {planDurations.map(({ months, label }) => <option key={months} value={months}>{label} · {months} {months === 1 ? "month" : "months"}</option>)}
            <option value="custom">Custom duration</option>
          </select>
        </PlanField>
        {draft.duration === "custom" ? <FormField error={error?.errors?.customMonths} hint="1 to 60 whole months." inputMode="numeric" label="Custom months" name="customMonths"
          onChange={(event) => setDraft({ ...draft, customMonths: event.target.value })} required value={draft.customMonths} /> : null}
        <FormField error={error?.errors?.price} hint={`${priceHint} Maximum ${formatPlanPrice(String(maxPlanPriceMinor), currency, digits)}.`}
          inputMode={digits === 0 ? "numeric" : "decimal"} label={`Plan price (${currency})`} name="price"
          onChange={(event) => setDraft({ ...draft, price: event.target.value })} required value={draft.price} />
        <PlanField error={error?.errors?.status} label="Initial status" name="status">
          <select {...control("status")} onChange={(event) => setDraft({ ...draft, status: event.target.value })} required>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </PlanField>
      </fieldset>
      <Button disabled={pending} size="lg" type="submit">{pending ? "Saving…" : "Create plan"}</Button>
    </form>
  );
}

export function PlanStatusForm({ action, name, status, permalink }: {
  action: CatalogueAction<PlanStatusState>; name: string; status: PlanStatus; permalink: string;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const actionLabel = status === "active" ? "Deactivate" : "Reactivate";
  return (
    <form action={dispatch} aria-busy={pending} className="space-y-2">
      <Button aria-label={actionLabel + " " + name} disabled={pending} size="sm" type="submit" variant="secondary">
        {pending ? "Updating…" : actionLabel}
      </Button>
      {!pending && state.status !== "idle" ? (
        <p className={cn("text-sm", state.status === "error" ? "text-danger" : "text-sage-deep")}
          role={state.status === "error" ? "alert" : "status"}>{state.message}</p>
      ) : null}
    </form>
  );
}
