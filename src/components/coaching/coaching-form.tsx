"use client";

import { useActionState, useId } from "react";
import { saveCoaching } from "@/app/(portal)/gyms/[gymId]/[portal]/progress/coaching-actions";
import { Button } from "@/components/ui/button";
import { bodyFatMethods, measurementFields, type CoachingContext, type CoachingKind, type CoachingRow } from "@/lib/coaching/model";

const fieldClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
export function CoachingForm({ context, kind, request, assigned, allowed, record }: {
  context: CoachingContext; kind: CoachingKind; request: string; assigned: boolean; allowed?: boolean; record?: CoachingRow;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(
    saveCoaching.bind(null, context, kind, record?.record_id ?? null, record?.revision ?? 0),
    { status: "idle", request },
  );
  return <form action={action} className="space-y-3" aria-busy={pending}>
    <input type="hidden" name="coachingRequest" value={state.request} />
    {kind === "consent" ? <div className="space-y-1.5">
      <label className="block text-sm font-semibold" htmlFor={id}>Allow your current trainer to record and review new measurements</label>
      <select id={id} name="allowed" defaultValue={allowed ? "yes" : "no"} key={String(allowed)} className={fieldClass}>
        <option value="no">Keep measurements private</option><option value="yes">Allow the current trainer</option>
      </select>
    </div> : kind === "measurement" ? <>
      <fieldset className="grid gap-3 sm:grid-cols-2" disabled={pending}>
        <legend className="mb-2 text-sm font-semibold">Recorded measurements</legend>
        {measurementFields.map(([field, label]) => <label key={field} className="space-y-1 text-sm">
          <span>{label}</span><input name={field} inputMode="decimal" className={fieldClass} />
        </label>)}
      </fieldset>
      <label className="block space-y-1 text-sm"><span>Body fat measurement method</span>
        <select name="method" className={fieldClass}><option value="">Choose a method if applicable</option>
          {bodyFatMethods.map(method => <option key={method} value={method}>{method.replaceAll("_"," ")}</option>)}</select></label>
    </> : <div className="space-y-2">
      <label className="block text-sm font-semibold" htmlFor={id}>{kind === "workout_note" ? "Your workout note" : kind === "outcome" ? "Workout outcome" : "Coaching note"}</label>
      <textarea id={id} name="text" className={fieldClass} rows={3} maxLength={1500} required defaultValue={record?.content.text} />
      {kind === "workout_note" && assigned ? <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 accent-primary" name="share" value="yes" defaultChecked={record?.shared} />
        Share this note with your current trainer
      </label> : null}
    </div>}
    <Button type="submit" disabled={pending}>{pending ? "Saving…" : kind === "consent" ? "Save permission" : "Save record"}</Button>
    {state.message ? <p className="text-sm" role={state.status === "error" ? "alert" : "status"}>{state.message}</p> : null}
  </form>;
}
