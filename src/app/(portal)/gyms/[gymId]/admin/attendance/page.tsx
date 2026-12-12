import { CalendarDays, ScanLine, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { AttendanceLog, CheckInDesk } from "@/components/attendance/admin-attendance";
import { AttendanceCorrectionHistory } from "@/components/attendance/correction-history";
import { OpenVisits } from "@/components/attendance/visit-actions";
import { AttendanceDate } from "@/components/attendance/visit-time";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { attendanceHref, attendancePage, parseAttendanceFilters } from "@/lib/attendance/filters";
import { findAttendanceCandidates, readAdminAttendance, readAttendanceClock, readCandidateEligibility, readOpenAttendanceVisits } from "@/lib/attendance/read";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymSettingsHref } from "@/lib/gyms/settings";
import type { DirectorySearchParams } from "@/lib/members/directory-filters";
import { checkOutVisit, recordCheckIn } from "./actions";

export const metadata: Metadata = { title: "Attendance", robots: { index: false } };
type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<DirectorySearchParams> };

async function AttendanceContent({ params, searchParams }: Props) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;

  const { gymId: gym, gymName } = access.membership;
  const clock = await readAttendanceClock(access.supabase, gym);
  const filters = parseAttendanceFilters(query);
  const correction = z.object({ correctionMember: z.uuid(), correctionDate: z.iso.date() }).safeParse(query);
  const [log, candidates, openVisits] = clock.kind === "ready" ? await Promise.all([
    readAdminAttendance(access.supabase, gym, clock.today, filters),
    findAttendanceCandidates(access.supabase, gym, filters.lookup, filters.candidate),
    readOpenAttendanceVisits(access.supabase, gym),
  ]) : [null, null, null];
  const ready = clock.kind === "ready" && log?.kind === "ready" && candidates !== null;
  const tracked = openVisits?.kind === "ready" && openVisits.enabled;
  const eligibleMembers = tracked && clock.kind === "ready" && candidates?.kind === "ready" && candidates.members.length
    ? await readCandidateEligibility(access.supabase, gym, clock.today, openVisits.graceDays, candidates.members)
    : undefined;

  return (
    <PortalShell gymId={gym} backHref={gymPortalHref(gym, "gym_admin")} backLabel="Gym Admin" operational>
      <OperationHeader gym={gymName} title="Attendance" emblem={<ScanLine />}
        detail="Record member visits and review the gym’s daily attendance." />
      {correction.success ? <Suspense fallback={<p className="mt-4 text-sm text-muted-foreground" role="status">Loading corrections…</p>}>
        <AttendanceCorrectionHistory supabase={access.supabase} gymId={gym} filters={filters}
          member={correction.data.correctionMember} day={correction.data.correctionDate}
          page={Math.min(attendancePage(query.correctionPage), 10000)} />
      </Suspense> : null}
      {ready ? (
        <>
          <OperationReveal className="mt-5" delay={0.04}>
            <Card className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-sage/25 bg-[#edf1e8] px-4 py-4 sm:px-6">
              <PanelHeading detail={clock.timezone} icon={<CalendarDays aria-hidden="true" />} title="Today at the gym" />
              <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-right">
                <p className="text-sm font-bold text-sage-deep"><AttendanceDate date={clock.today} /></p>
                <p className="flex items-center gap-2 rounded-xl border border-sage/20 bg-surface-raised px-3 py-1.5 text-xs font-bold text-sage-deep">
                  <span className="type-number text-xl">{log.todayCount}</span> checked in today
                </p>
              </div>
            </Card>
          </OperationReveal>
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]">
            <OperationReveal className="space-y-5" delay={0.08}>
              <CheckInDesk action={recordCheckIn.bind(null, gym, clock.today)} candidates={candidates} filters={filters} gymId={gym}
                verifyMembership={tracked} eligibleMembers={eligibleMembers} />
              {openVisits?.kind === "ready" && (openVisits.enabled || openVisits.rows.length || openVisits.hasMore) ?
                <OpenVisits action={checkOutVisit.bind(null, gym)} visits={openVisits.rows} hasMore={openVisits.hasMore} /> : null}
              {openVisits?.kind === "unavailable" ? <p className="text-sm text-muted-foreground" role="status">Open visits could not be loaded.</p> : null}
            </OperationReveal>
            <OperationReveal delay={0.12}>
              <AttendanceLog filters={filters} gymId={gym} log={log} today={clock.today} />
            </OperationReveal>
          </div>
        </>
      ) : (
        <Card className="mt-5 space-y-3 rounded-2xl p-4 sm:p-6">
          <PanelHeading icon={<CalendarDays aria-hidden="true" />} title={clock.kind === "unconfigured" ? "Set the gym timezone"
            : log?.kind === "pending" ? "Attendance activation pending" : "Attendance could not be loaded"} />
          <p className="text-sm text-muted-foreground" role="status">{clock.kind === "unconfigured" ? "A gym timezone is required to record visits on the correct day."
            : log?.kind === "pending" ? "Attendance will be available after the database migration is activated for this environment."
              : "Reload Attendance to try again."}</p>
          {clock.kind === "unconfigured" ? <Button asChild variant="secondary">
            <Link href={gymSettingsHref(gym)} prefetch={false}><Settings2 aria-hidden="true" />Open Gym Settings</Link>
          </Button> : <Button asChild variant="secondary"><a href={attendanceHref(gym, filters)}>Reload Attendance</a></Button>}
        </Card>
      )}
    </PortalShell>
  );
}

function AttendanceLoading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-7xl space-y-4 p-4 sm:p-8">
      <p className="text-sm font-semibold text-muted-foreground" role="status">Loading attendance…</p>
      <Skeleton className="h-28 rounded-2xl motion-reduce:animate-none" />
      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <Skeleton className="h-48 rounded-2xl motion-reduce:animate-none" />
        <Skeleton className="h-64 rounded-2xl motion-reduce:animate-none" />
      </div>
    </main>
  );
}

export default function AttendancePage(props: Props) {
  return <Suspense fallback={<AttendanceLoading />}><AttendanceContent {...props} /></Suspense>;
}
