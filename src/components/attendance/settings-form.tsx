"use client";

import { useActionState, useEffect, useRef } from "react";

import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import type { AttendanceSettingsState } from "@/app/(portal)/gyms/[gymId]/admin/settings/attendance-actions";

const field = "h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

export function AttendanceSettingsForm({ action, enabled, graceDays, revision }: {
  action: (previous: AttendanceSettingsState, form: FormData) => Promise<AttendanceSettingsState>;
  enabled: boolean; graceDays: number; revision: string;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.status !== "idle") feedback.current?.focus();
  }, [state]);
  return <form action={dispatch} className="space-y-4" aria-busy={pending}>
    <input type="hidden" name="revision" value={revision} />
    <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={pending} key={revision}>
      <label className="grid gap-1.5 text-sm font-semibold">Visit tracking
        <select className={field} name="tracking" defaultValue={enabled ? "enabled" : "disabled"}>
          <option value="disabled">Daily check-in only</option>
          <option value="enabled">Check-in and checkout</option>
        </select>
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">Membership grace period
        <select className={field} name="grace" defaultValue={graceDays}>
          {Array.from({ length: 8 }, (_, days) => <option key={days} value={days}>{days === 0 ? "No grace period" : `${days} ${days === 1 ? "day" : "days"}`}</option>)}
        </select>
      </label>
    </fieldset>
    <p className="text-sm leading-relaxed text-muted-foreground">
      Tracking allows one visit per gym-local day and checks membership eligibility on entry. Staff can still close previous visits after turning off tracking.
    </p>
    <OperationSubmit pending={pending}>Save attendance settings</OperationSubmit>
    {state.status !== "idle" ? <OperationNotice ref={feedback} tabIndex={-1} tone={state.status === "error" ? "error" : "success"}>
      {state.message}
    </OperationNotice> : null}
  </form>;
}
