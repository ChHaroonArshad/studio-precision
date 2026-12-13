import { randomUUID } from "node:crypto";
import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { coachingBoard, measurementFields, type CoachingContext, type CoachingKind } from "@/lib/coaching/model";
import { CoachingForm } from "./coaching-form";

const labels: Record<CoachingKind, string> = {
  coaching: "Coaching note", outcome: "Workout outcome", workout_note: "Workout note", measurement: "Measurements", consent: "Measurement permission",
};

export async function CoachingPanel({ context, supabase, historyHref, before }: {
  context: CoachingContext; supabase: AuthenticatedUser["supabase"]; historyHref: string; before?: string;
}) {
  const { data, error } = await supabase.rpc("coaching_records", {
    p_gym: context.gymId, p_role: context.role, p_member: context.memberId ?? null,
    p_workout: context.workoutId ?? null, p_before: before ?? null,
  });
  const board = coachingBoard.safeParse(data).data;
  if (board?.kind === "unavailable") return null;
  const personal = context.role === "member";
  const kind = context.workoutId ? personal ? "workout_note" : "outcome" : "coaching";
  const rows = board?.kind === "ready" ? board.rows.slice(0,20) : [];
  const older = board?.kind === "ready" && board.rows.length > 20 ? rows.at(-1)?.recorded_at : undefined;
  return <Card className="mt-5 space-y-4 rounded-2xl p-4 sm:p-6">
    <PanelHeading title={context.workoutId ? "Workout notes and outcomes" : "Coaching records"} icon={<NotebookPen aria-hidden="true" />} />
    {error || board?.kind !== "ready" ? <p role="status" className="text-sm text-muted-foreground">Coaching records are currently unavailable.</p> : <>
      {personal && context.workoutId ? <p className="text-sm text-muted-foreground">Workout notes are private unless you share them with your current trainer.</p> : null}
      {rows.length ? <ul className="divide-y divide-border border-y border-border">{rows.map(row => <li key={row.record_id} className="space-y-2 py-3">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm"><strong>{labels[row.kind]}</strong>
          <span className="text-muted-foreground">{row.mine ? "You" : row.kind === "workout_note" ? "Member" : "Trainer"} · Revision {row.revision}</span>
          <time dateTime={row.recorded_at} className="text-muted-foreground">{row.recorded_at.slice(0,10)}</time>
          {row.kind === "workout_note" && personal ? <span className="text-muted-foreground">{row.shared ? "Shared with trainer" : "Private"}</span> : null}
        </div>
        {row.content.text ? <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{row.content.text}</p> : <dl className="grid gap-1 text-sm sm:grid-cols-2">
          {measurementFields.filter(([field]) => row.content[field]).map(([field,label]) =>
            <div key={field} className="flex gap-2"><dt>{label}</dt><dd className="tabular-nums">{row.content[field]}</dd></div>)}
          {row.content.method ? <div className="flex gap-2"><dt>Method</dt><dd>{row.content.method.replaceAll("_"," ")}</dd></div> : null}
        </dl>}
        {row.mine && row.kind !== "measurement" && row.kind !== "consent" ? <details>
          <summary className="w-fit cursor-pointer rounded-sm text-sm font-semibold underline outline-offset-4">Revise record</summary>
          <div className="mt-3"><CoachingForm context={context} kind={row.kind} request={randomUUID()} assigned={board.assigned} record={row} /></div>
        </details> : null}
      </li>)}</ul> : <p className="text-sm text-muted-foreground">There are no coaching records to show here.</p>}
      {before || older ? <nav aria-label="Coaching record pages" className="flex flex-wrap gap-4 text-sm">
        {before ? <Link className="underline" href={historyHref} prefetch={false}>Latest records</Link> : null}
        {older ? <Link className="underline" href={historyHref + (historyHref.includes("?") ? "&" : "?") + "coachingBefore=" + encodeURIComponent(older)} prefetch={false}>Older records</Link> : null}
      </nav> : null}
      {!before && (!personal || context.workoutId) ? <CoachingForm context={context} kind={kind} request={randomUUID()} assigned={board.assigned} /> : null}
      {!before && personal && !context.workoutId && board.assigned ? <CoachingForm context={context} kind="consent" request={randomUUID()} assigned allowed={board.measurement_allowed} /> : null}
      {!before && !personal && !context.workoutId && board.measurement_allowed ? <details className="border-t border-border pt-3">
        <summary className="w-fit cursor-pointer rounded-sm text-sm font-semibold underline outline-offset-4">Record a member-authorized measurement</summary>
        <div className="mt-3"><CoachingForm context={context} kind="measurement" request={randomUUID()} assigned /></div>
      </details> : null}
    </>}
  </Card>;
}
