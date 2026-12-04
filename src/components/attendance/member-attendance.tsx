import { CalendarDays, ScanLine } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { memberAttendanceHref } from "@/lib/attendance/filters";
import { readMemberAttendance } from "@/lib/attendance/read";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { AttendanceDate, CheckInTime } from "./visit-time";

export async function MemberAttendance({ supabase, gymId, href, membershipPage, page }: {
  supabase: AuthenticatedUser["supabase"]; gymId: string; href: string; membershipPage: number; page: number;
}) {
  const data = await readMemberAttendance(supabase, gymId, page);
  function pageHref(number: number) {
    return memberAttendanceHref(href, membershipPage, number);
  }
  return (
    <Card className="scroll-mt-24 space-y-4 rounded-2xl p-4 sm:p-5" id="attendance" tabIndex={-1}>
      <section aria-labelledby="member-attendance-heading" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PanelHeading icon={<ScanLine aria-hidden="true" />} id="member-attendance-heading" title="Attendance summary" />
          {data.kind === "ready" ? <Badge className="type-number rounded-full" variant="sage">{data.count} total {data.count === 1 ? "check-in" : "check-ins"}</Badge> : null}
        </div>
        {data.kind !== "ready" ? (
          <div className="space-y-3">
            <p className="rounded-lg border border-border bg-background px-3.5 py-3 text-sm text-muted-foreground" role="status">
              {data.kind === "pending" ? "Attendance access is awaiting activation for this environment." : "Attendance could not be loaded. Reload to try again."}
            </p>
            {data.kind === "unavailable" ? <Button asChild variant="secondary"><a href={pageHref(page)}>Reload attendance</a></Button> : null}
          </div>
        ) : (
          <>
            {data.rows.length ? <ol aria-label="Your check-ins" className="divide-y divide-border rounded-xl border border-border bg-surface">
              {data.rows.map((row) => (
                <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-3 text-sm" key={row.attendance_date}>
                  <span className="flex items-center gap-2 font-bold text-foreground">
                    <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-sage-deep" /><AttendanceDate date={row.attendance_date} />
                  </span>
                  <span className="text-muted-foreground"><CheckInTime timestamp={row.checked_in_at} timezone={row.timezone} /></span>
                </li>
              ))}
            </ol> : <EmptyState className="rounded-xl px-4 py-5" icon={<ScanLine aria-hidden="true" className="size-4" />}
              title={page > 1 ? "No check-ins on this page" : "No attendance recorded"}
              description={page > 1 ? "Return to the first page to see your check-ins." : "Your visits will appear here after gym staff check you in."} />}
            {page > 1 || data.hasNext ? <nav aria-label="Personal attendance pages" className="flex flex-wrap items-center gap-2">
              {page > 1 ? <Button asChild variant="secondary"><Link href={pageHref(data.rows.length ? page - 1 : 1)} prefetch={false}>
                {data.rows.length ? "Newer check-ins" : "First page"}
              </Link></Button> : null}
              <span className="type-number text-sm text-muted-foreground">Page {page}</span>
              {data.hasNext ? <Button asChild variant="secondary"><Link href={pageHref(page + 1)} prefetch={false}>Older check-ins</Link></Button> : null}
            </nav> : null}
          </>
        )}
      </section>
    </Card>
  );
}

export function MemberAttendanceLoading() {
  return <Card aria-busy="true" className="scroll-mt-24 space-y-3 rounded-2xl p-4 sm:p-5" id="attendance" tabIndex={-1}>
    <p className="text-sm font-semibold text-muted-foreground" role="status">Loading your attendance…</p>
    <Skeleton className="h-16 motion-reduce:animate-none" />
  </Card>;
}
