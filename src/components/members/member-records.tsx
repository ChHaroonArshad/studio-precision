import { Activity, CalendarDays, Dumbbell, ReceiptText } from "lucide-react";
import Link from "next/link";

import { CheckInTime, AttendanceDate, VisitOutcome } from "@/components/attendance/visit-time";
import { FormField } from "@/components/auth/form-field";
import { PanelHeading } from "@/components/operations/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { attendanceHref, attendancePage, parsePersonalAttendanceDates } from "@/lib/attendance/filters";
import { readAdminMemberAttendance } from "@/lib/attendance/read";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { billingHref, billingPageSize, ledgerEntryLabel, paymentMethodName, receiptLabel } from "@/lib/billing/model";
import { readAdminMemberFinance } from "@/lib/billing/read";
import type { DirectorySearchParams } from "@/lib/members/directory-filters";
import { activityLabels, readMemberActivity, readMemberWorkouts } from "@/lib/members/operations";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { calendarDateInZone, formatMembershipDate } from "@/lib/memberships/dates";
import { workoutHref } from "@/lib/workouts/model";
import { gymPortalHref } from "@/config/portals";

type Props = {
  supabase: AuthenticatedUser["supabase"];
  gymId: string;
  memberId: string;
  memberNumber: string;
  profileHref: string;
  query: DirectorySearchParams;
};

function sectionHref(href: string, values: Record<string, string | number>) {
  return href + (href.includes("?") ? "&" : "?") + new URLSearchParams(
    Object.entries(values).map(([key,value]) => [key,String(value)]),
  );
}

function HistoryPages({ page, next, href }: { page: number; next: boolean; href: (page: number) => string }) {
  if (page === 1 && !next) return null;
  return <nav aria-label="History pages" className="flex flex-wrap items-center gap-3">
    {page > 1 && <Button asChild variant="secondary"><Link href={href(page-1)} prefetch={false}>Previous</Link></Button>}
    <span className="text-sm">Page {page}</span>
    {next && page < 10000 && <Button asChild variant="secondary"><Link href={href(page+1)} prefetch={false}>Next</Link></Button>}
  </nav>;
}

const utc = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function RecordTime({ date }: { date: string }) {
  return <time dateTime={date}>{utc.format(new Date(date))} UTC</time>;
}

export async function AdminMemberWorkouts({ supabase, gymId, memberId, profileHref, query }: Props) {
  const page = Math.min(10000, attendancePage(query.workoutPage));
  const result = await readMemberWorkouts(supabase, gymId, memberId, page);
  return <Card className="mt-5 space-y-4 p-4 sm:p-5">
    <PanelHeading title="Workout assignments" detail="Scheduled, ended and completed workouts for this member." icon={<Dumbbell aria-hidden="true" />} />
    {result.kind !== "ready" ? <p role="status">Workout assignments could not be loaded. Try again shortly.</p> : <>
      {result.rows.length ? <ul className="divide-y divide-border rounded-lg border border-border">
        {result.rows.map(row => {
          const status = row.completed_at ? "Completed" : row.ended_at ? "Ended"
            : row.scheduled_on > calendarDateInZone(row.timezone) ? "Upcoming" : "Open";
          return <li className="flex flex-wrap items-start justify-between gap-3 p-4" key={row.id}>
            <div className="min-w-0 space-y-1">
              <h3 className="font-bold [overflow-wrap:anywhere]">{row.title}</h3>
              <p className="text-sm text-muted-foreground">Scheduled {formatMembershipDate(row.scheduled_on)} · {row.timezone} · {row.exercises} {row.exercises === 1 ? "exercise" : "exercises"}</p>
              <p className="text-sm text-muted-foreground">Assigned <RecordTime date={row.assigned_at} />{row.template_trainer ? <> · Template trainer {row.template_trainer}</> : null}</p>
              {row.completed_at ? <p className="text-sm text-muted-foreground">Completed <RecordTime date={row.completed_at} /></p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant={status === "Completed" ? "sage" : status === "Upcoming" ? "gold" : "neutral"}>{status}</Badge>
              <Button asChild variant="secondary" size="sm"><Link href={workoutHref(gymId, "gym_admin", row.id)} prefetch={false}>Open workout<span className="sr-only"> {row.title}</span></Link></Button>
            </div>
          </li>;
        })}
      </ul> : <p role="status">No workout assignments on this page.</p>}
      <HistoryPages page={page} next={result.more} href={next => sectionHref(profileHref, { section: "workouts", workoutPage: next })} />
    </>}
  </Card>;
}

export async function AdminMemberActivity({ supabase, gymId, memberId, profileHref, query }: Props) {
  const page = Math.min(10000, attendancePage(query.activityPage));
  const result = await readMemberActivity(supabase, gymId, memberId, page);
  const termBase = gymPortalHref(gymId, "gym_admin") + "/memberships";
  return <Card className="mt-5 space-y-4 p-4 sm:p-5">
    <PanelHeading title="Member activity" detail="Dated events from the member’s operational records." icon={<Activity aria-hidden="true" />} />
    {result.kind !== "ready" ? <p role="status">Activity could not be loaded. Try again shortly.</p> : <>
      {result.rows.length ? <ol className="divide-y divide-border rounded-lg border border-border">
        {result.rows.map(row => {
          const href = !row.record_id ? null : row.kind.startsWith("membership_") ? termBase + "/" + row.record_id
            : row.kind.startsWith("payment_") ? billingHref(gymId, "gym_admin") + "/" + row.record_id
            : row.kind.startsWith("workout_") ? workoutHref(gymId, "gym_admin", row.record_id) : null;
          return <li className="flex flex-wrap items-center justify-between gap-3 p-4" key={row.kind + row.key}>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <h3 className="font-bold">{activityLabels[row.kind]}</h3>
              <p className="text-sm text-muted-foreground"><RecordTime date={row.occurred_at} />{row.label ? <> · {row.label}</> : null}</p>
            </div>
            {href ? <Button asChild variant="secondary" size="sm"><Link href={href} prefetch={false}>Open record<span className="sr-only"> for {activityLabels[row.kind]}</span></Link></Button> : null}
          </li>;
        })}
      </ol> : <p role="status">No recorded activity on this page.</p>}
      <HistoryPages page={page} next={result.more} href={next => sectionHref(profileHref, { section: "activity", activityPage: next })} />
    </>}
  </Card>;
}

export async function AdminMemberAttendance({ supabase, gymId, memberId, memberNumber, profileHref, query }: Props) {
  const bounds = parsePersonalAttendanceDates({ from:query.visitFrom, to:query.visitTo });
  const page = Math.min(10000,attendancePage(query.visitPage));
  const result = bounds === null ? null : await readAdminMemberAttendance(supabase,gymId,memberId,page,bounds);
  const [formPath, filters] = profileHref.split("?");
  const formKeys = Array.from(new URLSearchParams(filters));
  const dates: Record<string,string> = bounds ? { visitFrom:bounds.from,visitTo:bounds.to } : {};
  return <Card className="mt-5 space-y-4 p-4 sm:p-5">
    <PanelHeading title="Attendance history" detail="Recorded check-ins and their original gym timezones." icon={<CalendarDays aria-hidden="true" />} />
    <form action={formPath} className="flex flex-wrap items-end gap-3">
      {formKeys.map(([key,value]) => <input type="hidden" key={key} name={key} value={value} />)}
      <input type="hidden" name="section" value="attendance" />
      <FormField label="Visits from" name="visitFrom" type="date" defaultValue={bounds?.from} required />
      <FormField label="Visits through" name="visitTo" type="date" defaultValue={bounds?.to} required />
      <Button type="submit" variant="secondary">Filter visits</Button>
      {bounds !== undefined && <Button variant="ghost" asChild><Link href={sectionHref(profileHref,{section:"attendance"})} prefetch={false}>Clear dates</Link></Button>}
    </form>
    {!result ? <p role="alert">Choose two valid dates with the end on or after the start.</p> :
      result.kind !== "ready" ? <p role="status">Attendance history is unavailable. Try again shortly.</p> : <>
        <Badge variant="sage">{result.count} {result.count === 1 ? "check-in" : "check-ins"}</Badge>
        {result.rows.length ? <ul aria-label="Recorded visits" className="divide-y divide-border rounded-lg border border-border">
          {result.rows.map(visit => <li key={visit.attendance_date} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
            <AttendanceDate date={visit.attendance_date} />
            <span className="grid gap-1">
              <span>In <CheckInTime timestamp={visit.checked_in_at} timezone={visit.timezone} /></span>
              <span className="text-xs text-muted-foreground"><VisitOutcome visit={visit} /></span>
            </span>
          </li>)}
        </ul> : <p role="status">No check-ins match this period.</p>}
        <HistoryPages page={page} next={result.hasNext} href={next => sectionHref(profileHref,{section:"attendance",visitPage:next,...dates})} />
      </>}
    <Button asChild variant="secondary"><Link href={attendanceHref(gymId,{lookup:memberNumber})} prefetch={false}>Open Attendance Desk</Link></Button>
  </Card>;
}

const money = (minor: string, currency: string, digits: number) =>
  (minor.startsWith("-") ? "−" : "") + formatPlanPrice(minor.replace(/^-/,""),currency,digits);

export async function AdminMemberPayments({ supabase, gymId, memberId, memberNumber, profileHref, query }: Props) {
  const page = Math.min(10000,attendancePage(query.paymentPage));
  const result = await readAdminMemberFinance(supabase,gymId,memberId,page);
  const register = gymPortalHref(gymId,"gym_admin")+"/memberships";
  const receiptBase = billingHref(gymId,"gym_admin");
  return <Card className="mt-5 space-y-4 p-4 sm:p-5">
    <PanelHeading title="Payment history" detail="Recognized obligations, payment allocations and receipts for this member." icon={<ReceiptText aria-hidden="true" />} />
    {result.kind !== "ready" ? <p role="status">This member’s billing history is unavailable. Try again shortly.</p> : <>
      {result.data.balances.length ? <ul aria-label="Member balances" className="grid gap-3">
        {result.data.balances.map(row => <li key={row.currency+"-"+row.digits} className="rounded-lg border border-border bg-background p-3">
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs font-bold">Billed</dt><dd>{money(row.billed,row.currency,row.digits)}</dd></div>
            <div><dt className="text-xs font-bold">Paid after reversals</dt><dd>{money(row.paid,row.currency,row.digits)}</dd></div>
            <div><dt className="text-xs font-bold">Outstanding</dt><dd>{money(row.outstanding,row.currency,row.digits)}</dd></div>
          </dl>
        </li>)}
      </ul> : <p role="status">No recognized obligations for this member.</p>}
      {result.data.entries.length ? <ul aria-label="Member payment entries" className="divide-y divide-border rounded-lg border border-border">
        {result.data.entries.slice(0,billingPageSize).map(entry => <li key={entry.id} className="grid min-w-0 gap-2 p-3 text-sm md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-1">
            <p className="font-bold [overflow-wrap:anywhere]">{entry.reversal_of ? "−" : ""}{money(entry.amount_minor,entry.currency,entry.currency_minor_digits)} · {paymentMethodName(entry.method)}</p>
            <p className="text-xs text-muted-foreground"><time dateTime={entry.recorded_on}>{formatMembershipDate(entry.recorded_on)}</time> · {entry.timezone}</p>
            {entry.reference && <p className="text-xs [overflow-wrap:anywhere]">Reference {entry.reference}</p>}
            <Link href={register+"/"+entry.obligation_id} prefetch={false} className="text-sage-deep underline">{entry.plan_name}</Link>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={entry.reversal_of||entry.reversed_by||entry.status==="partially_reversed"?"gold":"sage"}>
              {entry.reversed_by?"Reversed":entry.reversal_of||entry.status==="partially_reversed"?ledgerEntryLabel(entry):"Recorded"}
            </Badge>
            <Button asChild size="sm" variant="secondary"><Link href={receiptBase+"/"+entry.id} prefetch={false}>Receipt {receiptLabel(entry.receipt_number)}</Link></Button>
          </div>
        </li>)}
      </ul> : <p>No payment entries on this page.</p>}
      <HistoryPages page={page} next={result.data.entries.length>billingPageSize} href={next => sectionHref(profileHref,{section:"payments",paymentPage:next})} />
    </>}
    <Button asChild variant="secondary"><Link href={billingHref(gymId,"gym_admin",{q:memberNumber})} prefetch={false}>Open billing workspace</Link></Button>
  </Card>;
}
