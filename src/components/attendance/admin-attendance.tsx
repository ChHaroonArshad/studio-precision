import { CalendarDays, ChevronLeft, ChevronRight, Download, ScanLine, Search, UsersRound } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { memberInitials } from "@/components/members/member-identity";
import { PrivateMemberSearch } from "@/components/members/private-member-search";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { attendanceExportHref, attendanceHref, type AttendanceFilters } from "@/lib/attendance/filters";
import type { findAttendanceCandidates, readAdminAttendance } from "@/lib/attendance/read";
import { memberSearchLimit } from "@/lib/members/directory-filters";
import { cn } from "@/lib/utils";
import { applyAttendanceFilters, correctVisit } from "@/app/(portal)/gyms/[gymId]/admin/attendance/actions";
import { findMemberContacts } from "@/app/(portal)/gyms/[gymId]/admin/members/search-actions";

import { CheckInForm, type CheckInAction } from "./check-in-form";
import { attendanceCorrectionHref } from "./correction-history";
import { VisitCorrectionForm } from "./visit-actions";
import { AttendanceDate, CheckInTime, VisitOutcome } from "./visit-time";

const fieldClass = "motion-control h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors hover:border-sage focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

export function CheckInDesk({ action, candidates, filters, gymId, verifyMembership, eligibleMembers }: {
  action: CheckInAction;
  candidates: Awaited<ReturnType<typeof findAttendanceCandidates>>;
  filters: AttendanceFilters;
  gymId: string;
  verifyMembership?: boolean;
  eligibleMembers?: Set<string> | null;
}) {
  return (
    <Card className="space-y-4 rounded-2xl p-4 sm:p-5" id="check-in">
      <PanelHeading icon={<ScanLine aria-hidden="true" />} title="Check in a member" />
      <Form action={applyAttendanceFilters.bind(null,gymId,"check-in")} className="space-y-2.5 rounded-xl border border-border bg-[#f7f5ee] p-3.5" key={filters.lookup}>
        {filters.date ? <input name="date" type="hidden" value={filters.date} /> : null}
        {filters.search ? <input name="q" type="hidden" value={filters.search} /> : null}
        <label className="block text-sm font-bold" htmlFor="check-in-lookup">Find an active member</label>
        <input className={fieldClass} defaultValue={filters.lookup} id="check-in-lookup" maxLength={memberSearchLimit}
          name="lookup" placeholder="Name or member number" required type="search" />
        <Button type="submit" variant="secondary"><Search aria-hidden="true" />Find member</Button>
      </Form>
      <PrivateMemberSearch gymId={gymId} attendance={filters} permalink={attendanceHref(gymId,filters)}
        action={findMemberContacts.bind(null,gymId,{ search:"",status:"active",page:1 },true)} />
      {candidates.kind === "unavailable" ? <p className="rounded-lg border border-danger/25 bg-danger-soft/60 p-3 text-sm text-danger" role="alert">
        Member lookup could not be completed. Try the search again.
      </p> : candidates.members.length ? (
        <ul aria-label="Members available for check-in" className="divide-y divide-border rounded-xl border border-border bg-surface-raised">
          {candidates.members.map((member, index) => (
            <li className="p-2 sm:p-2.5" key={member.id}>
              <OperationReveal className="space-y-2.5 rounded-lg p-1.5" delay={Math.min(index, 4) * 0.055}>
              <MemberName name={member.full_name} number={member.member_number} />
              {eligibleMembers?.has(member.id) ? <Badge variant="sage">Eligible term on file</Badge> : null}
              {eligibleMembers && !eligibleMembers.has(member.id)
                ? <p className="text-sm text-muted-foreground">No eligible term for today.</p>
                : <CheckInForm action={action} member={member.id} name={member.full_name} permalink={attendanceHref(gymId, filters)} />}
              </OperationReveal>
            </li>
          ))}
        </ul>
      ) : filters.lookup || filters.candidate ? (
        <p className="rounded-lg border border-dashed border-border px-3.5 py-3 text-sm text-muted-foreground" role="status">No active members match this search.</p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">Each member can be checked in once per gym day.</p>
      {verifyMembership ? <p className="text-xs leading-relaxed text-muted-foreground">Check-in also requires an eligible membership term.</p> : null}
    </Card>
  );
}

function MemberName({ name, number }: { name: string; number: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg border border-sage/15 bg-sage-soft text-xs font-extrabold text-sage-deep">
        {memberInitials(name)}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-bold [overflow-wrap:anywhere]">{name}</p>
        <p className="type-number text-xs text-muted-foreground [overflow-wrap:anywhere]">{number}</p>
      </div>
    </div>
  );
}

export function AttendanceLog({ filters, gymId, log, today }: {
  filters: AttendanceFilters;
  gymId: string;
  log: Extract<Awaited<ReturnType<typeof readAdminAttendance>>, { kind: "ready" }>;
  today: string;
}) {
  const recent = log.date === null;
  const tabs = [{ label: "Today", date: "", active: log.date === today }, { label: "Recent history", date: "recent", active: recent }];
  const pageHref = (page: number) => attendanceHref(gymId, { ...filters, page }) + "#attendance-log";

  return (
    <Card aria-labelledby="attendance-log-title" className="scroll-mt-4 rounded-2xl" id="attendance-log" tabIndex={-1}>
      <div className="space-y-4 border-b border-border p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PanelHeading icon={<UsersRound aria-hidden="true" />} id="attendance-log-title" title="Attendance log" />
          <nav aria-label="Attendance views" className="flex flex-wrap gap-1">
            {tabs.map(({ label, date, active }) => (
              <Link aria-current={active ? "page" : undefined} className={cn(buttonVariants({ size: "sm", variant: "ghost" }),
                active && "border-sage/25 bg-sage-soft text-sage-deep")}
                href={attendanceHref(gymId, { ...filters, date, page: 1 }) + "#attendance-log"}
                key={label} prefetch={false}>{label}</Link>
            ))}
          </nav>
        </div>
        <Form action={applyAttendanceFilters.bind(null,gymId,"attendance-log")} className="grid items-end gap-3 rounded-xl border border-border bg-[#f7f5ee] p-3.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]"
          key={JSON.stringify([filters.date, filters.search])} role="search">
          {recent ? <input name="view" type="hidden" value="recent" /> : null}
          {filters.lookup ? <input name="lookup" type="hidden" value={filters.lookup} /> : null}
          {filters.candidate ? <input name="member" type="hidden" value={filters.candidate} /> : null}
          <div className="min-w-0">
            <label className="mb-1.5 block text-sm font-bold" htmlFor="attendance-search">Search attendance</label>
            <input className={fieldClass} defaultValue={filters.search} id="attendance-search" maxLength={memberSearchLimit}
              name="q" placeholder="Name or member number" type="search" />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-sm font-bold" htmlFor="attendance-date">Date</label>
            <input className={fieldClass} defaultValue={log.date ?? ""} id="attendance-date" max={today} name="date" type="date" />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="submit" variant="secondary"><Search aria-hidden="true" />Apply filters</Button>
            {filters.date || filters.search ? <Button asChild variant="ghost">
              <Link href={attendanceHref(gymId, { lookup: filters.lookup }) + "#attendance-log"} prefetch={false}>Clear filters</Link>
            </Button> : null}
          </div>
        </Form>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
        <p className="flex items-center gap-2 font-semibold text-sage-deep">
          <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
          {log.date ? <AttendanceDate date={log.date} /> : "All dates"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="type-number rounded-full" variant="sage">{log.count} {log.count === 1 ? "check-in" : "check-ins"}</Badge>
          {log.count > 0 && <Button asChild size="sm" variant="secondary">
            <a href={attendanceExportHref(gymId, log.date, filters.search)}><Download aria-hidden="true" />Export CSV</a>
          </Button>}
        </div>
      </div>
      {log.rows.length ? (
        <ul aria-label="Recorded check-ins" className="divide-y divide-border border-y border-border bg-surface-raised">
          {log.rows.map((row, index) => (
            <li className="min-w-0 px-4 py-3.5 sm:px-5" key={row.member_id + row.attendance_date}>
              <OperationReveal className="grid min-w-0 gap-2 min-[640px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] min-[640px]:items-center" delay={Math.min(index, 4) * 0.055}>
                <MemberName name={row.member.full_name} number={row.member.member_number} />
                <div className="space-y-1 pl-[2.875rem] text-xs text-muted-foreground min-[640px]:pl-0 min-[640px]:text-right">
                  <p>{recent ? <><AttendanceDate date={row.attendance_date} /> · </> : null}
                    <span className="font-bold text-sage-deep"><CheckInTime timestamp={row.checked_in_at} timezone={row.timezone} /></span></p>
                  <p><VisitOutcome visit={row} /></p>
                </div>
              </OperationReveal>
              {row.session_tracked ? <>
                <VisitCorrectionForm visit={row} action={correctVisit.bind(null, gymId, {
                  member: row.member_id, day: row.attendance_date, start: row.checked_in_at, end: row.checked_out_at,
                })} />
                <Link className="mt-2 inline-block rounded-sm text-xs font-semibold text-sage-deep underline focus-visible:outline-2"
                  href={attendanceCorrectionHref(gymId, filters, row.member_id, row.attendance_date)} prefetch={false}>
                  Review corrections<span className="sr-only"> for {row.member.full_name}</span>
                </Link>
              </> : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="px-4 pb-4 sm:px-5 sm:pb-5">
          <EmptyState className="rounded-xl bg-background/35" icon={<ScanLine aria-hidden="true" className="size-5" />}
            title={filters.page > 1 ? "No check-ins on this page" : filters.search ? "No matching check-ins" : "No check-ins yet"}
            description={filters.page > 1 ? "Return to the first page to see the current results."
              : filters.search ? "Try another name, member number, or date." : "Check-ins will appear here after they’re recorded."} />
        </div>
      )}
      {filters.page > 1 || log.hasNext ? (
        <nav aria-label="Attendance log pages" className="flex flex-wrap items-center gap-2 p-4 sm:px-5">
          {filters.page > 1 ? <Button asChild variant="secondary">
            <Link href={pageHref(log.rows.length ? filters.page - 1 : 1)} prefetch={false}><ChevronLeft aria-hidden="true" />{log.rows.length ? "Previous" : "First page"}</Link>
          </Button> : null}
          <span className="type-number text-sm text-muted-foreground">Page {filters.page}</span>
          {log.hasNext ? <Button asChild variant="secondary">
            <Link href={pageHref(filters.page + 1)} prefetch={false}>Next<ChevronRight aria-hidden="true" /></Link>
          </Button> : null}
        </nav>
      ) : null}
    </Card>
  );
}
