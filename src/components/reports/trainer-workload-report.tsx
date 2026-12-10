import { CalendarDays, Download, UsersRound } from "lucide-react";
import Link from "next/link";

import { PrintReceiptButton } from "@/components/billing/print-receipt-button";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationPagination } from "@/components/operations/pagination";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { classesHref } from "@/lib/classes/model";
import { membersDirectoryHref } from "@/lib/members/directory-filters";
import { reportsHref } from "@/lib/reports/model";
import { readTrainerWorkload } from "@/lib/trainers/read";
import { trainerDetailsHref, trainerLabel, trainerListingHref } from "@/lib/trainers/routes";
import { workloadHref, workloadMetrics, workloadPageSize, type TrainerWorkloadSelection } from "@/lib/trainers/workload";

const dateInput = "h-11 min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-base sm:text-sm";
const number = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const messages = {
  invalid: "Choose a valid period of up to 366 days through today and an available trainer.",
  trainer_unavailable: "The selected trainer is unavailable in this gym.",
  pending: "Trainer workload reporting is awaiting database activation.",
  unconfigured: "Configure this gym’s timezone before running the report.",
  limited: "Report request limit reached. Try again in a minute.",
  unavailable: "Trainer workload could not be loaded. Try again.",
  denied: "Trainer workload is unavailable.",
} as const;

export async function TrainerWorkloadReportView({ gymId, gymName, supabase, selection }: {
  gymId: string; gymName: string; supabase: AuthenticatedUser["supabase"]; selection: TrainerWorkloadSelection | null;
}) {
  const result = selection ? await readTrainerWorkload(supabase, gymId, selection) : { kind: "invalid" } as const;
  const report = result.kind === "ready" ? result : null;
  const scope = { ...selection, from: report?.from ?? selection?.from, to: report?.to ?? selection?.to };
  const page = selection?.page ?? 1;
  const selected = selection?.trainer && report?.rows[0];
  const rows = report?.rows.slice(0, workloadPageSize) ?? [];

  return <PortalShell gymId={gymId} backHref={reportsHref(gymId)} backLabel="Reports" operational>
    <OperationHeader gym={gymName} title="Trainer workload" emblem={<UsersRound aria-hidden="true" />}
      detail="Compare recorded coaching, workout and assignment activity for a gym-local period."
      actions={report && rows.length ? <>
        <Button asChild variant="secondary"><a href={workloadHref(gymId, scope, true)}><Download aria-hidden="true" />Export this page</a></Button>
        <PrintReceiptButton />
      </> : null} />
    <div className="mt-5 space-y-5">
      <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
        <PanelHeading title="Reporting period" icon={<CalendarDays aria-hidden="true" />} />
        <form action={reportsHref(gymId)} method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="view" value="trainer-workload" />
          {selection?.trainer ? <input type="hidden" name="trainer" value={selection.trainer} /> : null}
          <label className="grid gap-1.5 text-sm font-bold">From
            <input type="date" name="from" className={dateInput} defaultValue={scope.from ?? ""} max={report?.today} /></label>
          <label className="grid gap-1.5 text-sm font-bold">Through
            <input type="date" name="to" className={dateInput} defaultValue={scope.to ?? ""} max={report?.today} /></label>
          <Button type="submit">Apply dates</Button>
          {selection?.trainer ? <Button asChild variant="secondary"><Link prefetch={false} href={workloadHref(gymId, { from: scope.from, to: scope.to })}>All trainers</Link></Button> : null}
        </form>
      </Card>
      {result.kind !== "ready" ? <Card className="p-5"><p role="status">{messages[result.kind]}</p></Card> :
        <section data-print-document className="space-y-4" aria-label="Trainer workload results">
          <div>
            <p className="hidden text-sm font-bold print:block">{gymName} · Trainer workload</p>
            <h2 className="type-section-title">{selected ? trainerLabel(selected.trainer_name, selected.trainer_id) : "Trainer comparison"}</h2>
            <p className="text-sm text-muted-foreground">{result.from} through {result.to} · {result.timezone} · Page {page}</p>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Current assigned members reflect today’s roster. Other totals use recorded activity in the period. Session minutes come from scheduled start and end times. Bookings represent reservations. Verified attendance comes from check-in records.</p>
          </div>
          {!rows.length ? <Card className="p-5"><p role="status">No trainers on this page.</p></Card> :
            <>
              {/* // MOTION: Reveal the report once, with a static reading order for reduced motion and print. */}
              <OperationReveal className="grid gap-4 lg:grid-cols-2 print:grid-cols-1">
                {rows.map((row) => {
                  const name = trainerLabel(row.trainer_name, row.trainer_id);
                  const trainer = row.trainer_id;
                  const calendar = classesHref(gymId, "gym_admin") + "/calendar?" + new URLSearchParams({ view: "month", date: result.from, trainer });
                  return <Card key={trainer} className="min-w-0 space-y-3 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="type-section-title [overflow-wrap:anywhere]">{name}</h3>
                      <span className="rounded-full border border-border px-2 py-1 text-xs font-semibold">{row.trainer_status === "revoked" ? "Revoked" : "Active"}</span>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {workloadMetrics(row).map(({ label, value }) => <div key={label} className="min-w-0 rounded-md bg-surface-muted p-2.5">
                        <dt className="text-xs font-semibold text-muted-foreground [overflow-wrap:anywhere]">{label}</dt>
                        <dd className="font-bold tabular-nums">{value === null ? "Unavailable" : number.format(value)}</dd>
                      </div>)}
                    </dl>
                    {row.scheduled === 0 && row.bookings === 0 && row.workouts_issued === 0 && row.workouts_completed === 0 &&
                      row.assignments_started === 0 && row.assignments_ended === 0 && row.assignments_at_close === 0
                      ? <p className="text-sm text-muted-foreground">No recorded activity in this period.</p> : null}
                    <div className="flex flex-wrap gap-2 print:hidden">
                      {!selection?.trainer ? <Button asChild variant="secondary" size="sm"><Link prefetch={false} aria-label={"Filter to " + name}
                        href={workloadHref(gymId, { from: result.from, to: result.to, trainer })}>Filter to trainer</Link></Button> : null}
                      <Button asChild variant="ghost" size="sm"><Link prefetch={false} href={trainerListingHref(trainerDetailsHref(gymId, trainer), { month: result.from })}>Trainer details</Link></Button>
                      <Button asChild variant="ghost" size="sm"><Link prefetch={false} href={calendar}>Open calendar month</Link></Button>
                      {row.trainer_status === "active" ? <Button asChild variant="ghost" size="sm"><Link prefetch={false}
                        href={membersDirectoryHref(gymId, { search: "", status: "active", trainer, page: 1 })}>Current members</Link></Button> : null}
                    </div>
                  </Card>;
                })}
              </OperationReveal>
              <div className="print:hidden"><OperationPagination page={page} more={result.rows.length > workloadPageSize && page < 1000}
                href={(next) => workloadHref(gymId, { ...scope, page: next })} /></div>
            </>}
        </section>}
    </div>
  </PortalShell>;
}
