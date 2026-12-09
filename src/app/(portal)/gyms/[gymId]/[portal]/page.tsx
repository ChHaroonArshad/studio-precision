import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { MemberAttendance, MemberAttendanceLoading } from "@/components/attendance/member-attendance";
import { GymAdminWorkspace } from "@/components/portal/gym-admin-workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { RoleDashboardLoading } from "@/components/role-dashboard/dashboard-shell";
import { RoleDashboard } from "@/components/role-dashboard/role-dashboard";
import { TrainerWorkspace } from "@/components/trainers/trainer-pages";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberWorkoutOverview } from "@/components/workouts/member-overview";
import { MemberNotificationPreview } from "@/components/communications/member-notification-preview";
import { MemberBalanceSummary, MemberScheduleSummary, MemberSummaryLoading } from "@/components/role-dashboard/member-summary";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { attendancePage } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
import { readWorkspaceBrand } from "@/lib/gyms/read-branding";
import { readMemberDashboard } from "@/lib/memberships/member-dashboard";
import { membershipHistoryPage } from "@/lib/memberships/read";
import { trainerPage, trainerSearch } from "@/lib/trainers/routes";

export const metadata: Metadata = { title: "Studio workspace", robots: { index: false } };

type PortalProps = {
  params: Promise<{ gymId: string; portal: string }>;
  searchParams: Promise<{ membershipPage?: string | string[]; attendancePage?: string | string[]; q?: string | string[]; page?: string | string[];
    from?:string|string[];to?:string|string[] }>;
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
    const [data, identity] = await Promise.all([readMemberDashboard(access.supabase, gymId, page), readWorkspaceBrand(gymId)]);
    const firstName = data.kind === "ready" || data.kind === "unlinked" ? data.firstName : undefined;
    const href = gymPortalHref(gymId, "member");
    return <RoleDashboard firstName={firstName} role="member" scope={identity?.brand?.display_name ?? gymName} identity={identity}
      liveMembership={{ data, href, page }}
      liveWorkouts={<Suspense fallback={<div id="workouts" className="scroll-mt-24" tabIndex={-1} role="status" aria-busy="true">
        <Skeleton className="h-32 w-full rounded-2xl motion-reduce:animate-none" aria-label="Loading assigned workouts" />
      </div>}>
        <MemberWorkoutOverview gymId={gymId} supabase={access.supabase} />
      </Suspense>}
      liveAttendance={<Suspense fallback={<MemberAttendanceLoading />}>
        <MemberAttendance gymId={gymId} href={href} membershipPage={page} page={attendancePage(query.attendancePage)}
          month={data.kind==="ready"?data.today?.slice(0,7):undefined} supabase={access.supabase} />
      </Suspense>}
      liveSchedule={<Suspense fallback={<MemberSummaryLoading id="sessions" label="training and bookings" />}><MemberScheduleSummary gymId={gymId} href={href} supabase={access.supabase} /></Suspense>}
      liveBalance={<Suspense fallback={<MemberSummaryLoading id="payments" label="billing" />}><MemberBalanceSummary gymId={gymId} href={href} supabase={access.supabase} /></Suspense>}
      liveNotifications={<Suspense fallback={<MemberSummaryLoading id="notifications" label="notifications" />}><MemberNotificationPreview gymId={gymId} href={href} supabase={access.supabase} /></Suspense>} />;
  }

  if (role === "trainer") {
    const query = await searchParams;
    return <TrainerWorkspace membership={access.membership} supabase={access.supabase} firstName={access.firstName} userId={access.userId}
      search={trainerSearch(query.q)} page={trainerPage(query.page)} />;
  }

  const period=await searchParams;
  return <GymAdminWorkspace membership={access.membership} supabase={access.supabase} from={period.from} to={period.to} />;
}

export default function GymPortalPage(props: PortalProps) {
  return (
    <Suspense fallback={<RoleDashboardLoading />}>
      <PortalContent {...props} />
    </Suspense>
  );
}
