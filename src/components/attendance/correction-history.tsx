import { History } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { PanelHeading } from "@/components/operations/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { attendanceHref, type AttendanceFilters } from "@/lib/attendance/filters";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { AttendanceDate, CheckInTime } from "./visit-time";

const timestamp = z.iso.datetime({ offset: true });
const correctionRows = z.array(z.object({
  id: z.uuid(), occurred_at: timestamp, reason: z.string().max(500), corrected_by_you: z.boolean(),
  previous_in: timestamp, previous_out: timestamp.nullable(), revised_in: timestamp, revised_out: timestamp.nullable(),
})).max(21);

const minutes = (start: string, end: string | null) => end === null ? "Duration unknown" :
  new Intl.NumberFormat("en", { maximumFractionDigits: 2, style: "unit", unit: "minute" })
    .format((Date.parse(end) - Date.parse(start)) / 60_000);

export async function AttendanceCorrectionHistory({ supabase, gymId, filters, member, day, page }: {
  supabase: AuthenticatedUser["supabase"]; gymId: string; filters: AttendanceFilters; member: string; day: string; page: number;
}) {
  const { data, error } = await supabase.rpc("read_attendance_corrections", {
    p_gym: gymId, p_member: member, p_day: day, p_page: page,
  }, { get: true });
  const rows = error ? undefined : correctionRows.safeParse(data).data;
  const href = (next: number) => attendanceCorrectionHref(gymId, filters, member, day, next);
  return <Card className="mt-5 scroll-mt-4 space-y-3 rounded-2xl p-4 sm:p-6" id="correction-history" tabIndex={-1}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <PanelHeading title="Attendance corrections" detail="The original and revised timestamps are shown in UTC."
        icon={<History aria-hidden="true" />} />
      <Button asChild size="sm" variant="secondary"><Link prefetch={false} href={attendanceHref(gymId, filters) + "#attendance-log"}>Back to log</Link></Button>
    </div>
    <p className="text-sm font-bold">Visit on <AttendanceDate date={day} /></p>
    {rows === undefined ? <p className="text-sm text-muted-foreground" role="status">Correction history is unavailable.</p> :
      rows.length ? <ol className="divide-y divide-border rounded-xl border border-border">
        {rows.slice(0,20).map(row => <li className="space-y-2 p-3 sm:p-4" key={row.id}>
          <p className="break-words text-sm font-semibold">{row.reason}</p>
          <p className="text-xs text-muted-foreground">
            {row.corrected_by_you ? "Recorded by you · " : "Recorded by a Gym Admin · "}
            <CheckInTime timestamp={row.occurred_at} timezone="UTC" showDate />
          </p>
          <dl className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
            <CorrectionTimes label="Original" start={row.previous_in} end={row.previous_out} />
            <CorrectionTimes label="Revised" start={row.revised_in} end={row.revised_out} />
          </dl>
        </li>)}
      </ol> : <p className="text-sm text-muted-foreground">No corrections are recorded on this page.</p>}
    {rows && (page > 1 || rows.length > 20) ? <nav aria-label="Correction history pages" className="flex flex-wrap gap-2">
      {page > 1 ? <Button asChild variant="secondary" size="sm"><Link prefetch={false} href={href(page-1)}>Newer corrections</Link></Button> : null}
      {page < 10000 && rows.length > 20 ? <Button asChild variant="secondary" size="sm"><Link prefetch={false} href={href(page+1)}>Older corrections</Link></Button> : null}
    </nav> : null}
  </Card>;
}

function CorrectionTimes({ label, start, end }: { label: string; start: string; end: string | null }) {
  return <div className="min-w-0 rounded-lg border border-border bg-background p-2.5">
    <dt className="font-bold text-foreground">{label}</dt>
    <dd>In <CheckInTime timestamp={start} timezone="UTC" showDate /></dd>
    {end ? <dd>Out <CheckInTime timestamp={end} timezone="UTC" showDate /></dd> : null}
    <dd>{minutes(start,end)}</dd>
  </div>;
}

export function attendanceCorrectionHref(gymId: string, filters: AttendanceFilters, member: string, day: string, page = 1) {
  const [route, current] = attendanceHref(gymId, filters).split("?");
  const query = new URLSearchParams(current);
  query.set("correctionMember", member);
  query.set("correctionDate", day);
  if (page > 1) query.set("correctionPage", String(page));
  return route + "?" + query.toString() + "#correction-history";
}
