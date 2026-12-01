import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListChecks, ScanLine, Settings2, UsersRound } from "lucide-react";

import { MemberAttendance, MemberAttendanceLoading } from "@/components/attendance/member-attendance";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { RoleDashboardLoading } from "@/components/role-dashboard/dashboard-shell";
import { RoleDashboard } from "@/components/role-dashboard/role-dashboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { gymPortalHref, gymPortals, roleForPortal } from "@/config/portals";
import { attendanceHref, attendancePage } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { membersDirectoryHref } from "@/lib/members/directory-filters";
import { membershipPlansHref } from "@/lib/membership-plans/catalogue";
import { readMemberDashboard } from "@/lib/memberships/member-dashboard";
import { membershipHistoryPage } from "@/lib/memberships/read";

export const metadata: Metadata = { title: "Studio workspace", robots: { index: false } };

type PortalProps = {
  params: Promise<{ gymId: string; portal: string }>;
  searchParams: Promise<{ membershipPage?: string | string[]; attendancePage?: string | string[] }>;
};

async function PortalContent({ params, searchParams }: PortalProps) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role) notFound();
  const access = await requireGymRole(gymId, role);

  if (access.kind !== "authorized") {
    return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  }

  if (role === "member") {
    const { gymId, gymName } = access.membership;
    const query = await searchParams;
    const page = membershipHistoryPage(query.membershipPage);
    const data = await readMemberDashboard(access.supabase, gymId, page);
    const firstName = data.kind === "ready" || data.kind === "unlinked" ? data.firstName : undefined;
    const href = gymPortalHref(gymId, "member");
    return <RoleDashboard firstName={firstName} role="member" scope={gymName}
      liveMembership={{ data, href, page }}
      liveAttendance={<Suspense fallback={<MemberAttendanceLoading />}>
        <MemberAttendance gymId={gymId} href={href} membershipPage={page} page={attendancePage(query.attendancePage)} supabase={access.supabase} />
      </Suspense>} />;
  }

  if (role === "trainer") {
    return <RoleDashboard firstName={access.firstName} role={role} scope={access.membership.gymName} />;
  }

  const copy = gymPortals.gym_admin;
  return (
    <PortalShell>
      <section aria-labelledby="role-heading" className="mt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="type-label break-words text-sage-deep">{access.membership.gymName}</p>
            <h1 className="mt-2 type-section-title text-foreground" id="role-heading">{copy.title}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <Link href={attendanceHref(access.membership.gymId)} prefetch={false}>
                <ScanLine aria-hidden="true" />
                Attendance
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href={gymSettingsHref(access.membership.gymId)} prefetch={false}>
                <Settings2 aria-hidden="true" />
                Gym Settings
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href={membersDirectoryHref(access.membership.gymId)} prefetch={false}>
                <UsersRound aria-hidden="true" />
                Members directory
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href={membershipPlansHref(access.membership.gymId)} prefetch={false}>
                <ListChecks aria-hidden="true" />
                Membership Plans
              </Link>
            </Button>
          </div>
        </div>
        <Card className="mt-6">
          <CardContent>
            <EmptyState
              className="rounded-md"
              description={copy.description}
              icon={<Settings2 aria-hidden="true" className="size-5" />}
              title={copy.emptyTitle}
            />
          </CardContent>
        </Card>
      </section>
    </PortalShell>
  );
}

export default function GymPortalPage(props: PortalProps) {
  return (
    <Suspense fallback={<RoleDashboardLoading />}>
      <PortalContent {...props} />
    </Suspense>
  );
}
