"use client";

import { DoorOpen, UsersRound } from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { PanelHeading } from "@/components/operations/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AttendanceLogRow, OpenAttendanceVisit } from "@/lib/attendance/read";

import type { CheckInAction } from "./check-in-form";
import { CheckInTime } from "./visit-time";

export function OpenVisits({ action, visits, hasMore }: {
  action: CheckInAction; visits: OpenAttendanceVisit[]; hasMore: boolean;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.status !== "idle") feedback.current?.focus();
  }, [state]);
  return (
    <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
      <PanelHeading title="Currently inside" detail="Open visits are listed oldest first." icon={<UsersRound aria-hidden="true" />} />
      {state.status !== "idle" ? <OperationNotice ref={feedback} tabIndex={-1} tone={state.status === "error" ? "error" : "success"}>
        {state.message}
      </OperationNotice> : null}
      {visits.length ? <form action={dispatch} aria-busy={pending}>
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface-raised">
          {visits.map(visit => <li className="flex flex-wrap items-center justify-between gap-3 p-3" key={visit.member_id}>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="text-sm font-bold">{visit.full_name} <span className="text-xs text-muted-foreground">{visit.member_number}</span></p>
              <p className="text-xs text-muted-foreground">In <CheckInTime timestamp={visit.checked_in_at} timezone={visit.timezone} showDate /></p>
            </div>
            <Button aria-label={"Check out " + visit.full_name} disabled={pending} name="visit" size="sm" type="submit"
              value={JSON.stringify({ member: visit.member_id, day: visit.attendance_date, start: visit.checked_in_at })} variant="secondary">
              <DoorOpen aria-hidden="true" />Check out
            </Button>
          </li>)}
        </ul>
        {pending ? <p className="mt-2 text-sm text-muted-foreground" role="status">Recording checkout…</p> : null}
      </form> : <p className="text-sm text-muted-foreground">No open visits.</p>}
      {hasMore ? <p className="text-xs text-muted-foreground">Showing the oldest 20 visits. More will appear as these are closed.</p> : null}
    </Card>
  );
}

const inputClass = "min-h-10 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

export function VisitCorrectionForm({ action, visit }: { action: CheckInAction; visit: AttendanceLogRow }) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" });
  const [start, setStart] = useState(visit.checked_in_at);
  const [end, setEnd] = useState(visit.checked_out_at ?? "");
  const [reason, setReason] = useState("");
  const feedback = useRef<HTMLParagraphElement>(null);
  const description = useId();
  useEffect(() => {
    if (state.status !== "idle") feedback.current?.focus();
  }, [state]);
  return <details className="mt-3 rounded-xl border border-border bg-background/45 p-3">
    <summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sage-deep">
      Correct visit times
    </summary>
    <form action={dispatch} aria-busy={pending} className="mt-3 space-y-3">
      <p className="text-xs leading-relaxed text-muted-foreground" id={description}>
        Keep the original visit date in {visit.timezone}. Use the exact offset, such as 2026-12-12T09:00:00+05:00.
        The previous times and the reason are retained. Leave checkout blank if the visit is still open.
      </p>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={pending}>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          Check-in timestamp
          <input aria-describedby={description} className={inputClass} maxLength={40} name="checkIn" onChange={event => setStart(event.target.value)} required value={start} />
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
          Checkout timestamp
          <input aria-describedby={description} className={inputClass} maxLength={40} name="checkOut" onChange={event => setEnd(event.target.value)}
            required={Boolean(visit.checked_out_at)} value={end} />
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold sm:col-span-2">
          Reason for correction
          <textarea className={inputClass} maxLength={500} name="reason" onChange={event => setReason(event.target.value)} required rows={2} value={reason} />
        </label>
      </fieldset>
      <OperationSubmit pending={pending}>Save correction</OperationSubmit>
      {state.status !== "idle" ? <OperationNotice ref={feedback} tabIndex={-1} tone={state.status === "error" ? "error" : "success"}>
        {state.message}
      </OperationNotice> : null}
    </form>
  </details>;
}
