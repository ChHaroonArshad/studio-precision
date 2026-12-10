import { CalendarDays, Dumbbell } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { classesHref, sessionDate, sessionTime } from "@/lib/classes/model";
import { readStaffClassCalendar } from "@/lib/classes/read";
import { calendarDateInZone } from "@/lib/memberships/dates";
import { readTrainerWorkload, type TrainerRosterRow } from "@/lib/trainers/read";
import { workloadHref, workloadMetrics, workloadMonthRange } from "@/lib/trainers/workload";
import { readTrainerTemplateActivity } from "@/lib/workouts/read";

const periodLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const linkStyle = "inline-flex min-h-10 items-center rounded-sm text-sm font-bold text-sage-deep underline underline-offset-4 focus-visible:outline-2";

export async function TrainerWorkload({ gymId, trainer, supabase, month, base }: {
  gymId: string; trainer: TrainerRosterRow; supabase: AuthenticatedUser["supabase"]; month?: string; base: string;
}) {
  const [calendar, workouts] = await Promise.all([
    readStaffClassCalendar(supabase, gymId, "month", month ?? null, trainer.trainer_id),
    readTrainerTemplateActivity(supabase, gymId, trainer.trainer_id),
  ]);
  const data = calendar.kind === "ready" && calendar.data.timezone !== null ? calendar.data : null;
  const zone = data?.timezone;
  const today = zone ? calendarDateInZone(zone) : null;
  const first = data?.first;
  const period = first && today && !data?.invalid_trainer ? workloadMonthRange(first, today) : null;
  const report = period ? await readTrainerWorkload(supabase, gymId, { ...period, trainer: trainer.trainer_id, page: 1 }) : null;
  const summary = report?.kind === "ready" ? report.rows[0] : undefined;
  const sessions = data?.sessions.filter(row => !row.cancelled_at && !data.invalid_trainer) ?? [];
  const groups = [
    { label: "Today", rows: sessions.filter(row => row.day === today) },
    { label: "Upcoming this month", rows: sessions.filter(row => today && row.day > today) },
    { label: "Earlier this month", rows: sessions.filter(row => today && row.day < today).toReversed() },
  ];
  const fullCalendar = classesHref(gymId, "gym_admin") + "/calendar?" + new URLSearchParams({
    view: "month", trainer: trainer.trainer_id, ...(first ? { date: first } : {}),
  }).toString();
  const returnParams = new URL(base, "http://localhost").searchParams;
  return (
    // MOTION: Reveal the two workload panels with the shared reduced-motion setting.
    <OperationReveal className="mt-5 grid gap-4 lg:grid-cols-2">
      <Card className="min-w-0 space-y-3 p-4 sm:p-5" id="trainer-workload">
        <PanelHeading title="Coaching schedule" icon={<CalendarDays aria-hidden="true" />} />
        <form action={base.split("?")[0] + "#trainer-workload"} method="get" className="flex flex-wrap items-end gap-2">
          {Array.from(returnParams).map(([name, value]) => <input key={name} name={name} type="hidden" value={value} />)}
          <label className="min-w-0 space-y-1 text-sm font-bold">
            <span className="block">Schedule month</span>
            <input type="month" name="month" min="0002-01" max="9998-12" defaultValue={first?.slice(0, 7) ?? month?.slice(0, 7)}
              className="h-10 max-w-full rounded-lg border border-border-strong bg-surface-raised px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep" />
          </label>
          <Button type="submit" size="sm" variant="secondary">View month</Button>
          {month ? <Link href={base + "#trainer-workload"} prefetch={false} className={linkStyle}>Current month</Link> : null}
        </form>
        {calendar.kind !== "ready" || data?.invalid_trainer ? <p role="status" className="text-sm text-muted-foreground">Schedule could not be loaded.</p> :
          !data || !zone || !today || !first ? <p className="text-sm text-muted-foreground">Set the gym timezone to view coaching dates.</p> :
          <>
            <p className="text-sm font-bold text-sage-deep">{periodLabel.format(new Date(first + "T00:00:00Z"))} · {zone}</p>
            {trainer.trainer_status === "revoked" ? <p className="text-sm text-muted-foreground">Trainer access is revoked. Scheduled records remain visible to admins.</p> : null}
            {summary ? <dl aria-label="Recorded workload through the reporting date" className="grid grid-cols-2 gap-2">
              {workloadMetrics(summary).slice(1, 4).map(({ label, value }) => <div key={label} className="rounded-md bg-surface-muted p-2.5">
                <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                <dd className="font-bold tabular-nums">{value === null ? "Unavailable" : number.format(value)}</dd>
              </div>)}
            </dl> : null}
            {data.sessions.length === 501 ? <p className="text-sm text-muted-foreground">This period exceeded the preview limit. Use the calendar’s day or week view for complete counts.</p> : null}
            {groups.map(({ label, rows }) => <div key={label} className="space-y-1 border-t border-border pt-2">
              <h3 className="text-sm font-bold">{label} <span className="text-muted-foreground tabular-nums">· {rows.length}</span></h3>
              {rows.length ? <ul className="space-y-1 text-sm">
                {rows.slice(0, 3).map(row => <li key={row.id} className="flex flex-wrap justify-between gap-x-2 [overflow-wrap:anywhere]">
                  <span>{row.title}</span><time className="text-muted-foreground" dateTime={row.starts_at}>{sessionDate(row.starts_at, zone)} · {sessionTime(row.starts_at, zone)}</time>
                </li>)}
              </ul> : <p className="text-sm text-muted-foreground">No sessions in this section.</p>}
            </div>)}
            <Link href={fullCalendar} prefetch={false} className={linkStyle}>Open trainer calendar</Link>
            <div><Link href={workloadHref(gymId, { ...period, trainer: trainer.trainer_id })} prefetch={false} className={linkStyle}>Historical workload report</Link></div>
          </>}
      </Card>
      <Card className="min-w-0 space-y-3 p-4 sm:p-5">
        <PanelHeading title="Workout assignment activity" icon={<Dumbbell aria-hidden="true" />}
          detail="Latest assignments using templates authored by this trainer." />
        {workouts.kind !== "ready" ? <p role="status" className="text-sm text-muted-foreground">Workout activity could not be loaded.</p> :
          workouts.rows.length ? <ul className="divide-y divide-border text-sm">
            {workouts.rows.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-x-2 py-2 [overflow-wrap:anywhere]">
              <span className="font-semibold">{row.title}</span>
              <span className="text-muted-foreground">{row.completed_at ? "Completed" : row.ended_at ? "Ended" : "Open"}
                {zone ? <> · <time dateTime={row.assigned_at}>{sessionDate(row.assigned_at, zone)}</time></> : null}
              </span>
            </li>)}
          </ul> : <p className="text-sm text-muted-foreground">There are no recorded assignments from this trainer’s templates.</p>}
      </Card>
    </OperationReveal>
  );
}
