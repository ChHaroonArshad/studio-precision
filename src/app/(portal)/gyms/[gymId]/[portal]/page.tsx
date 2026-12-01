import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { MemberAttendance, MemberAttendanceLoading } from "@/components/attendance/member-attendance";
import { GymAdminWorkspace } from "@/components/portal/gym-admin-workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { RoleDashboardLoading } from "@/components/role-dashboard/dashboard-shell";
import { RoleDashboard } from "@/components/role-dashboard/role-dashboard";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { attendancePage } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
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

  return <GymAdminWorkspace membership={access.membership} supabase={access.supabase} />;
}

export default function GymPortalPage(props: PortalProps) {
  return (
    <Suspense fallback={<RoleDashboardLoading />}>
      <PortalContent {...props} />
    </Suspense>
  );
}
