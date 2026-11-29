"use client";

import Link from "next/link";
import { Check, Clock3, Globe2 } from "lucide-react";
import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { authInputClassName, FormField } from "@/components/auth/form-field";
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
  children: ReactNode;
};

function SettingsSelect({ name, label, value, onChange, error, children }: SelectProps) {
  return (
    <div className="min-w-0">
      <label className="mb-2 block text-sm font-bold text-foreground" htmlFor={name}>{label}</label>
      <select
        aria-describedby={error ? name + "-error" : undefined}
        aria-invalid={Boolean(error)}
        className={cn(authInputClassName, "border-border", error && "border-danger focus:border-danger focus:ring-danger-soft")}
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
    <div aria-labelledby={mode + "-heading"} className="grid min-w-0 gap-3 py-4 sm:grid-cols-[minmax(7rem,1fr)_repeat(3,minmax(0,1fr))] sm:gap-4" role="group">
      <p className="self-start text-sm font-bold text-foreground sm:pt-8" id={mode + "-heading"}>{name}</p>
      <SettingsSelect error={errors?.[mode]} label="Status" name={mode} onChange={(next) => onChange({ ...value, mode: next })} value={value.mode}>
        <option disabled value="">Select a status</option>
        <option value="closed">Closed</option>
        <option value="open">Open</option>
      </SettingsSelect>
      {closed ? <p className="self-center text-sm text-muted-foreground sm:col-span-2 sm:pt-6">Closed all day</p> : (
        <div className="grid min-w-0 grid-cols-2 gap-3 sm:col-span-2 sm:gap-4">
          <FormField error={errors?.[opens]} label="Opens" name={opens} onChange={(event) => onChange({ ...value, opens: event.target.value })}
            required type="time" value={value.opens} />
          <FormField error={errors?.[closes]} label="Closes" name={closes} onChange={(event) => onChange({ ...value, closes: event.target.value })}
            required type="time" value={value.closes} />
        </div>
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
      <Card className="mt-6 space-y-4 p-5 sm:p-7">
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
    );
  }

  if (state.status === "stale") {
    return (
      <Card className="mt-6 space-y-4 p-5 sm:p-7">
        <div role="status">
          <h2 className="type-section-title text-foreground" ref={feedback} tabIndex={-1}>Settings changed since you opened the form</h2>
          <p className="mt-1 text-sm text-muted-foreground">Reload the current settings before editing again.</p>
        </div>
        <Button asChild variant="secondary"><a href={permalink}>Reload settings</a></Button>
      </Card>
    );
  }

  const error = state.status === "error" && !pending ? state : undefined;
  return (
    <form action={dispatch} aria-busy={pending} className="mt-6 space-y-5" noValidate onSubmit={submit} ref={form}>
      <input name="editToken" type="hidden" value={editToken} />
      {error ? (
        <p className="rounded-md border border-danger/30 bg-danger-soft p-3 text-sm font-semibold text-danger" data-form-error role="alert" tabIndex={-1}>
          {error.message}
        </p>
      ) : null}
      <fieldset className="min-w-0 space-y-5" disabled={pending}>
        <Card className="space-y-5 p-5 sm:p-7">
          <div className="flex items-center gap-2.5">
            <Globe2 aria-hidden="true" className="size-5 text-sage-deep" />
            <h2 className="type-section-title text-foreground">Gym profile</h2>
          </div>
          <FormField error={error?.errors?.displayName} label="Gym display name" name="displayName"
            onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} required value={draft.displayName} />
          <div className="grid gap-5 sm:grid-cols-2">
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
        <Card className="p-5 sm:p-7">
          <div className="flex items-center gap-2.5">
            <Clock3 aria-hidden="true" className="size-5 text-sage-deep" />
            <h2 className="type-section-title text-foreground">Weekly opening hours</h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Use the gym’s local time. Choose one same-day interval per open day.
            {!isConfigured ? " Days start marked closed during setup." : ""}
          </p>
          <div className="mt-3 divide-y divide-border/75">
            {draft.days.map((value, day) => (
              <HoursRow day={day} errors={error?.errors} key={weekdays[day]} value={value}
                onChange={(next) => setDraft({ ...draft, days: draft.days.map((current, index) => index === day ? next : current) })} />
            ))}
          </div>
        </Card>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending} size="lg" type="submit">{pending ? "Saving…" : "Save settings"}</Button>
        {pending ? <span className="sr-only" role="status">Saving gym settings.</span> : (
          <Button asChild size="lg" variant="secondary"><Link href={adminHref} prefetch={false}>Cancel</Link></Button>
        )}
      </div>
    </form>
  );
}
