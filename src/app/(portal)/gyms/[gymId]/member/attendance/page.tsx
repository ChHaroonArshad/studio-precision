import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { MemberAttendance, MemberAttendanceLoading } from "@/components/attendance/member-attendance";
import { FormField } from "@/components/auth/form-field";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref } from "@/config/portals";
import { attendancePage, parsePersonalAttendanceDates } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
import type { DirectorySearchParams } from "@/lib/members/directory-filters";

export const metadata: Metadata = { title: "Your attendance", robots: { index: false } };
type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<DirectorySearchParams> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const access = await requireGymRole(gymId, "member");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const { gymId: gym, gymName } = access.membership;
  const workspace = gymPortalHref(gym, "member");
  const path = workspace+"/attendance";
  const dates = parsePersonalAttendanceDates(query);
  return <PortalShell gymId={gym} backHref={workspace} backLabel="Back to workspace" operational>
    <OperationHeader compact gym={gymName} title="Your attendance" detail="Review your check-ins by month or by the dates recorded at the gym." emblem={<CalendarDays />} />
    <div className="mt-5 space-y-4">
      <Card className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
        <form action={path} aria-label="Filter by month" className="flex flex-wrap items-end gap-2">
          <FormField name="month" type="month" label="Month" defaultValue={dates?.month} required />
          <Button type="submit" variant="secondary">Show month</Button>
        </form>
        <form action={path} aria-label="Filter by date range" className="flex flex-wrap items-end gap-2">
          <FormField name="from" type="date" label="From" defaultValue={dates?.month ? undefined : dates?.from} required />
          <FormField name="to" type="date" label="Through" defaultValue={dates?.month ? undefined : dates?.to} required />
          <Button type="submit" variant="secondary">Show range</Button>
        </form>
        {dates !== undefined && <Button asChild variant="ghost" className="w-fit"><Link href={path} prefetch={false}>Clear dates</Link></Button>}
      </Card>
      {dates === null ? <p role="alert">Choose one valid month, or a date range with the end on or after the start.</p> :
        <MemberAttendance supabase={access.supabase} gymId={gym} href={path} page={attendancePage(query.page)} dates={dates} membershipPage={1} standalone />}
    </div>
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<MemberAttendanceLoading />}><Content {...props} /></Suspense>;
}
