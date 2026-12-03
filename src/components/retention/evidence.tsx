import { ArrowUpRight, CalendarClock, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Dumbbell, UsersRound } from "lucide-react";
import Link from "next/link";
import type { z } from "zod";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { crmHref } from "@/lib/crm/model";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { trainerDetailsHref } from "@/lib/trainers/routes";
import type { classEvidence, leadEvidence, peopleEvidence, trainerEvidence } from "@/lib/retention/model";

const card = "min-w-0 rounded-2xl p-4 sm:p-5 [overflow-wrap:anywhere]";
const evidenceStyle = "rounded-xl border border-border bg-surface px-3 py-2.5";
const quantity = new Intl.NumberFormat("en");
const number = (count: number) => quantity.format(count);

export const signalLabels = { renewal: "Renewal coming up", attendance: "Visits decreased", workouts: "Workouts unfinished", classes: "Class bookings decreased" };
type Person = z.infer<typeof peopleEvidence>;

function reasons(person: Person) {
  const { previous_visits, recent_visits, previous_bookings, recent_bookings, unfinished_workouts, ends_before } = person;
  return {
    renewal: ends_before ? `The term ends before ${formatMembershipDate(ends_before)}. No consecutive renewal is recorded.` : "",
    attendance: `${number(recent_visits)} ${recent_visits === 1 ? "visit" : "visits"} in the recent period, down from ${number(previous_visits)}. Ask whether a schedule change would help.`,
    workouts: `${number(unfinished_workouts)} assigned workouts in the recent period are unfinished. Review the training plan before following up.`,
    classes: `${number(recent_bookings)} retained ${recent_bookings === 1 ? "booking" : "bookings"} in the recent period, down from ${number(previous_bookings)}. Ask whether class times still work.`,
  };
}

export function PeopleEvidence({ gym, rows }: { gym: string; rows: Person[] }) {
  return <ul className="grid gap-3 lg:grid-cols-2">{rows.map((person, index) => <li key={person.id} className="min-w-0">
    {/* // MOTION: Reveal the first evidence cards in order while keeping the profile links operable. */}
    <OperationReveal className="h-full" delay={Math.min(index, 4) * 0.04}><Card className={`${card} flex h-full flex-col gap-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="text-lg font-extrabold tracking-tight">{person.full_name}</h2>
          <p className="text-xs text-muted-foreground">{person.member_number}</p></div>
        <Button asChild size="sm" variant="secondary"><Link prefetch={false} href={`/gyms/${gym}/admin/members/${person.id}`}>
          Review member <ArrowUpRight aria-hidden="true" /></Link></Button>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[["Visits", `${number(person.recent_visits)} / ${number(person.previous_visits)}`, "Recent / previous"],
          ["Workouts", `${number(person.completed_workouts)} / ${number(person.scheduled_workouts)}`, "Complete / assigned"],
          ["Class bookings", `${number(person.recent_bookings)} / ${number(person.previous_bookings)}`, "Recent / previous"],
          ["Term ends before", person.ends_before ? formatMembershipDate(person.ends_before) : "—",
            person.has_renewal ? "Renewal scheduled" : person.ends_before ? "Active term" : "No active term"]].map(([label, value, caption]) =>
          <div key={label} className={evidenceStyle}><dt className="text-xs font-bold text-sage-deep">{label}</dt>
            <dd className="mt-1 font-extrabold tabular-nums">{value}</dd><dd className="mt-1 text-xs text-muted-foreground">{caption}</dd></div>)}
      </dl>
      {person.signals.length ? <ul className="space-y-2 border-t border-border pt-3">{person.signals.map(signal => <li key={signal}>
        <p className="text-sm font-extrabold text-sage-deep">{signalLabels[signal]}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">{reasons(person)[signal]}</p>
      </li>)}</ul> : <p className="text-sm text-muted-foreground">No operational follow-up rules match the recorded activity.</p>}
    </Card></OperationReveal>
  </li>)}</ul>;
}

export function ClassEvidence({ gym, rows }: { gym: string; rows: z.infer<typeof classEvidence>[] }) {
  return <><ul className="grid gap-3 md:grid-cols-2">{rows.map(row => {
    const proportion = row.seats ? Math.round(row.bookings * 100 / row.seats) : 0;
    const regularlyFull = row.sessions >= 2 && row.bookings * 100 >= row.seats * 85;
    const lowBookings = row.sessions >= 2 && row.bookings * 100 <= row.seats * 35;
    return <li key={row.id}><Card className={`${card} space-y-3`}>
      <PanelHeading title={row.title} icon={<CalendarDays aria-hidden="true" />} />
      <p className="text-3xl font-extrabold text-sage-deep tabular-nums">{proportion}<span className="text-lg">%</span></p>
      <div aria-hidden="true" className="h-1.5 rounded-full bg-sage-soft"><div className="h-full rounded-full bg-sage-deep" style={{ width: `${Math.min(100, proportion)}%` }} /></div>
      <p className="text-sm font-semibold">{number(row.bookings)} retained bookings for {number(row.seats)} available seats</p>
      <p className="text-sm text-muted-foreground">{number(row.sessions)} completed class sessions · {number(row.full_sessions)} filled</p>
      {regularlyFull || lowBookings ? <p className={evidenceStyle + " text-sm leading-relaxed"}>
        {regularlyFull ? "At least 85% of seats were booked across multiple sessions. Review class capacity or available times."
          : "At most 35% of seats were booked across multiple sessions. Review the time slot and member interest."}</p> : null}
    </Card></li>;
  })}</ul>
  <Button asChild variant="secondary"><Link href={`/gyms/${gym}/admin/classes`} prefetch={false}>Review class schedule <ArrowUpRight aria-hidden="true" /></Link></Button></>;
}

export function TrainerEvidence({ gym, rows }: { gym: string; rows: z.infer<typeof trainerEvidence>[] }) {
  return <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map(row => <li key={row.id}><Card className={`${card} space-y-3`}>
    <PanelHeading title={row.name} icon={<Dumbbell aria-hidden="true" />} />
    <dl className="grid grid-cols-2 gap-2">{([["Current members", row.assigned], ["Upcoming classes", row.upcoming]] as const).map(([label, value]) =>
      <div key={label} className={evidenceStyle}><dt className="text-xs font-bold text-muted-foreground">{label}</dt>
        <dd className="mt-1 text-2xl font-extrabold text-sage-deep tabular-nums">{number(value)}</dd></div>)}</dl>
    <Button size="sm" asChild variant="secondary"><Link href={trainerDetailsHref(gym, row.id)} prefetch={false}>Review assignments <ArrowUpRight aria-hidden="true" /></Link></Button>
  </Card></li>)}</ul>;
}

export function LeadEvidence({ gym, rows }: { gym: string; rows: z.infer<typeof leadEvidence>[] }) {
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const rose = latest && previous && latest.leads > previous.leads;
  const fewerConversions = latest && previous && latest.converted < previous.converted;
  return <Card className={`${card} space-y-4`}>
    <PanelHeading title="Lead activity by week" detail="Each row counts recorded leads and member links during its seven-day period." icon={<ChartNoAxesCombined aria-hidden="true" />} />
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{rows.map(row => <li key={row.starts_on} className={evidenceStyle}>
      <p className="flex items-center gap-2 text-xs font-bold text-sage-deep"><CalendarClock aria-hidden="true" className="size-4 shrink-0" />
        Week starting {formatMembershipDate(row.starts_on)}</p>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <div><dt className="text-xs text-muted-foreground">Enquiries</dt><dd className="text-2xl font-extrabold tabular-nums">{number(row.leads)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Converted leads</dt><dd className="text-2xl font-extrabold tabular-nums">{number(row.converted)}</dd></div>
      </dl>
    </li>)}</ul>
    {rose && fewerConversions && <p className={evidenceStyle + " text-sm leading-relaxed"}>
      The latest week recorded {latest.leads} enquiries and {latest.converted} conversions, compared with {previous.leads} enquiries and {previous.converted} conversions the prior week. Review trial and follow-up queues before deciding on changes.
    </p>}
    <p className="flex items-start gap-2 text-sm text-muted-foreground"><ClipboardCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      A converted lead may have been created in an earlier week. For the completed-trial conversion rate, open Leads & referrals.</p>
    <Button asChild variant="secondary"><Link prefetch={false} href={crmHref(gym)}><UsersRound aria-hidden="true" /> Open leads & referrals</Link></Button>
  </Card>;
}
