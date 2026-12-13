import type { Metadata } from "next";
import { ChartLine } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { ProgressWorkspace } from "@/components/progress/workspace";
import { CoachingPanel } from "@/components/coaching/coaching-panel";
import { coachingCursor } from "@/lib/coaching/model";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { progressBoard, progressPage } from "@/lib/progress/model";

export const metadata: Metadata = { title: "Progress", robots: { index: false } };
type Props = { params: Promise<{ gymId: string; portal: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (role !== "member" && role !== "trainer") notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const query = await searchParams;
  const gym = access.membership.gymId;
  const root = gymPortalHref(gym, role);
  const page = progressPage(query.page);
  const memberId = role === "trainer" ? z.uuid().safeParse(query.member).data : undefined;
  const { data, error } = await access.supabase.rpc("member_progress_board", {
    p_gym: gym, p_role: role, p_member: memberId ?? null,
    p_offset: (page - 1) * 12,
  });
  const decoded = progressBoard.safeParse(data);
  return <PortalShell gymId={gym} operational backHref={root} backLabel="Back to workspace">
    <OperationHeader gym={access.membership.gymName} title={role === "member" ? "My progress" : "Progress review"}
      emblem={<ChartLine aria-hidden="true" />} detail={role === "member" ? "Record measurements, track training, and set your own goals."
        : "Review progress shared by your currently assigned members."} />
    {!error && decoded.success
      ? <ProgressWorkspace gym={gym} role={role} href={root + "/progress"} page={page} data={decoded.data} />
      : <p role="alert" className="mt-5 rounded-xl border border-border bg-surface-raised p-5">
        Progress is currently unavailable. Refresh the page to try again.
      </p>}
    {role === "member" ? <CoachingPanel context={{ gymId: gym, role }} supabase={access.supabase}
      historyHref={root + "/progress"} before={coachingCursor.safeParse(query.coachingBefore).data} /> : null}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalShell operational><div role="status" className="space-y-3">
    <p>Loading progress</p><Skeleton className="h-24 w-full motion-reduce:animate-none" />
  </div></PortalShell>}><Content {...props} /></Suspense>;
}
