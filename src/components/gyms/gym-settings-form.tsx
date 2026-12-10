"use client";

import Link from "next/link";
import { Check, Clock3, Globe2 } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { authInputClassName, FormField } from "@/components/auth/form-field";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { dayField, weekdays, type GymSettingsState, type GymSettingsValues } from "@/lib/gyms/settings";
import { cn } from "@/lib/utils";

type Props = {
  action: (previous: GymSettingsState, data: FormData) => Promise<GymSettingsState>;
  initial: GymSettingsValues;
  initialEditToken: string;
  adminHref: string;
  permalink: string;
  isConfigured: boolean;
  timezoneOptions: string[];
  currencyOptions: { code: string; name: string }[];
};

type SelectProps = {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  tone?: "open" | "closed";
  children: ReactNode;
};

function SettingsSelect({ name, label, value, onChange, error, tone, children }: SelectProps) {
  return (
    <div className="min-w-0">
      <label className="mb-2 block text-sm font-bold text-foreground" htmlFor={name}>{label}</label>
      <select
        aria-describedby={error ? name + "-error" : undefined}
        aria-invalid={Boolean(error)}
        className={cn(authInputClassName, "min-w-0 rounded-lg border-border", tone === "open" && "bg-sage-soft/55 text-sage-deep", tone === "closed" && "bg-surface-muted/45", error && "border-danger focus:border-danger focus:ring-danger-soft")}
        id={name}
        name={name}
        onChange={(event) => onChange(event.target.value)}
        required
        value={value}
      >
        {children}
      </select>
      {error ? <p className="mt-1.5 text-sm font-semibold text-danger" id={name + "-error"}>{error}</p> : null}
    </div>
  );
}

function HoursRow({ day, value, errors, onChange }: {
  day: number;
  value: GymSettingsValues["days"][number];
  errors?: Record<string, string>;
  onChange: (value: GymSettingsValues["days"][number]) => void;
}) {
  const name = weekdays[day];
  const mode = dayField(day, "mode");
  const opens = dayField(day, "opens");
  const closes = dayField(day, "closes");
  const closed = value.mode !== "open";

  return (
    <div aria-labelledby={mode + "-heading"} className="grid min-w-0 items-start gap-2.5 rounded-xl border border-border bg-surface px-3 py-3.5 min-[590px]:grid-cols-[minmax(6rem,0.85fr)_minmax(5.5rem,0.75fr)_minmax(0,2.1fr)] min-[590px]:gap-3" role="group">
      <p className="flex min-w-0 items-center gap-2.5 text-sm font-extrabold text-foreground min-[590px]:pt-8" id={mode + "-heading"}>
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", closed ? "bg-gold" : "bg-sage-deep")} />{name}
      </p>
      <SettingsSelect error={errors?.[mode]} label="Status" name={mode} onChange={(next) => onChange({ ...value, mode: next })} value={value.mode} tone={closed ? "closed" : "open"}>
        <option disabled value="">Select a status</option>
        <option value="closed">Closed</option>
        <option value="open">Open</option>
      </SettingsSelect>
      {closed ? <p className="self-center text-xs font-semibold text-muted-foreground min-[590px]:pt-6">Closed all day</p> : (
        <OperationReveal className="grid min-w-0 grid-cols-2 gap-2.5">
          <FormField error={errors?.[opens]} label="Opens" name={opens} onChange={(event) => onChange({ ...value, opens: event.target.value })}
            required type="time" value={value.opens} />
          <FormField error={errors?.[closes]} label="Closes" name={closes} onChange={(event) => onChange({ ...value, closes: event.target.value })}
            required type="time" value={value.closes} />
        </OperationReveal>
      )}
    </div>
  );
}

export function GymSettingsForm({ action, initial, initialEditToken, adminHref, permalink, isConfigured, timezoneOptions, currencyOptions }: Props) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const [draft, setDraft] = useState(state.status === "error" ? state.values ?? initial : initial);
  const [editToken] = useState(state.status === "error" ? state.editToken ?? initialEditToken : initialEditToken);
  const form = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLHeadingElement>(null);
  const submitted = useRef(false);

  useEffect(() => {
    submitted.current = false;
    if (state.status === "success" || state.status === "stale") feedback.current?.focus();
    if (state.status === "error") {
      (form.current?.querySelector<HTMLElement>("[aria-invalid='true']") ??
        form.current?.querySelector<HTMLElement>("[data-form-error]"))?.focus();
    }
  }, [state]);

  function submit(event: FormEvent<HTMLFormElement>) {
    if (submitted.current || pending) {
      event.preventDefault();
      return;
    }
    submitted.current = true;
  }

  if (state.status === "success") {
    return (
      <OperationReveal className="mt-5">
      <Card className="space-y-4 rounded-2xl border-sage/30 p-5 sm:p-7">
        <div className="flex items-start gap-3" role="status">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-sage-soft text-sage-deep">
            <Check aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 className="type-section-title text-foreground" ref={feedback} tabIndex={-1}>Settings saved</h2>
            <p className="mt-1 text-sm text-muted-foreground">Your gym profile and weekly hours are up to date.</p>
          </div>
        </div>
        <Button asChild variant="secondary"><Link href={adminHref} prefetch={false}>Back to Gym Admin</Link></Button>
      </Card>
      </OperationReveal>
    );
  }

  if (state.status === "stale") {
    return (
      <OperationReveal className="mt-5">
      <Card className="space-y-4 rounded-2xl border-gold/40 p-5 sm:p-7">
        <div role="status">
          <h2 className="type-section-title text-foreground" ref={feedback} tabIndex={-1}>Settings changed since you opened the form</h2>
          <p className="mt-1 text-sm text-muted-foreground">Reload the current settings before editing again.</p>
        </div>
        <Button asChild variant="secondary"><a href={permalink}>Reload settings</a></Button>
      </Card>
      </OperationReveal>
    );
  }

  const error = state.status === "error" && !pending ? state : undefined;
  return (
    // Keep the controlled draft when React resets the form after a rejected save.
    <form action={dispatch} aria-busy={pending} className="mt-6 space-y-5" noValidate
      onReset={(event) => event.preventDefault()} onSubmit={submit} ref={form}>
      <input name="editToken" type="hidden" value={editToken} />
      {error ? (
        <OperationNotice data-form-error tone="error" tabIndex={-1}>
          {error.message}
        </OperationNotice>
      ) : null}
      <fieldset className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,0.65fr)_minmax(0,1fr)]" disabled={pending}>
        <OperationReveal delay={0.055}>
        <Card className="space-y-5 rounded-2xl p-4 sm:p-6">
          <PanelHeading title="Gym profile" icon={<Globe2 aria-hidden="true" />} detail="Your gym’s name, local time, and billing currency." />
          <FormField error={error?.errors?.displayName} label="Gym display name" name="displayName"
            onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} required value={draft.displayName} />
          <div className="grid gap-4 rounded-xl border border-border bg-[#f8f6ef] p-3.5 sm:grid-cols-2 sm:p-4 xl:grid-cols-1">
            <SettingsSelect error={error?.errors?.timezone} label="Timezone" name="timezone" onChange={(timezone) => setDraft({ ...draft, timezone })} value={draft.timezone}>
              <option disabled value="">Select a timezone</option>
              {timezoneOptions.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </SettingsSelect>
            <SettingsSelect error={error?.errors?.currency} label="Currency" name="currency" onChange={(currency) => setDraft({ ...draft, currency })} value={draft.currency}>
              <option disabled value="">Select a currency</option>
              {currencyOptions.map(({ code, name }) => <option key={code} value={code}>{code} · {name}</option>)}
            </SettingsSelect>
          </div>
        </Card>
        </OperationReveal>
        <OperationReveal delay={0.11}>
        <Card className="scroll-mt-4 rounded-2xl p-4 sm:p-6" id="opening-hours">
          <PanelHeading title="Weekly opening hours" icon={<Clock3 aria-hidden="true" />}
            detail={"Use the gym’s local time. Choose one same-day interval per open day." + (!isConfigured ? " Days start marked closed during setup." : "")} />
          <div className="mt-4 space-y-2.5">
            {draft.days.map((value, day) => (
              <HoursRow day={day} errors={error?.errors} key={weekdays[day]} value={value}
                onChange={(next) => setDraft({ ...draft, days: draft.days.map((current, index) => index === day ? next : current) })} />
            ))}
          </div>
        </Card>
        </OperationReveal>
      </fieldset>
      <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-surface-raised p-3.5 shadow-soft">
        <OperationSubmit pending={pending}>Save settings</OperationSubmit>
        {pending ? <span className="sr-only" role="status">Saving gym settings.</span> : (
          <Button asChild size="lg" variant="secondary"><Link href={adminHref} prefetch={false}>Cancel</Link></Button>
        )}
      </div>
    </form>
  );
}
