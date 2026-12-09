import type { Metadata } from "next";
import { Bell, BellRing } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { CommunicationWorkspace } from "@/components/communications/workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { OperationHeader } from "@/components/operations/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { deliveryResponse, inboxResponse, notificationPageSize } from "@/lib/communications/model";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };
type Props = {
  params: Promise<{ gymId: string; portal: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role) notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;

  const query = await searchParams;
  const view = query.view === "preferences" ? "preferences" : query.view === "delivery" && role === "gym_admin" ? "delivery" : "inbox";
  const page = typeof query.page === "string" && /^\d{1,3}$/.test(query.page) ? Math.min(201, Math.max(1, Number(query.page))) : 1;
  const failed = query.state === "failed";
  const href = gymPortalHref(access.membership.gymId, role);
  const p_gym = access.membership.gymId;
  const offset = (page - 1) * notificationPageSize;
  const [inbox, delivery] = await Promise.all([
    access.supabase.rpc("communication_inbox", { p_gym, p_role: role, p_offset: view === "inbox" ? offset : 0 }),
    view === "delivery" ? access.supabase.rpc("communication_admin", { p_gym, p_offset: offset, p_failed: failed }) : null,
  ]);
  const parsedInbox = inboxResponse.safeParse(inbox.data);
  const parsedDelivery = deliveryResponse.safeParse(delivery?.data);
  return <PortalShell gymId={p_gym} operational backHref={href} backLabel="Back to workspace">
    <OperationHeader title="Notifications" gym={access.membership.gymName} emblem={<Bell aria-hidden="true" />}
      detail="Membership, classes, training, and billing updates from your gym."
      actions={role !== "trainer" && <Button asChild variant="secondary"><Link href={href+"/announcements"} prefetch={false}>Announcements</Link></Button>} />
    {parsedInbox.success && (view !== "delivery" || parsedDelivery.success)
      ? <CommunicationWorkspace gym={p_gym} role={role} href={href} view={view} page={page} failed={failed}
        inbox={parsedInbox.data} delivery={parsedDelivery.success ? parsedDelivery.data : null}
        streamHref={process.env.STUDIO_INBOX_REALTIME === "1" ? href + "/notifications/stream" : undefined} />
      : <p role="alert" className="mt-5 rounded-xl border border-border bg-surface-raised p-5 text-foreground">
        <BellRing aria-hidden="true" className="mr-2 inline size-4" />
        Notifications are unavailable. Refresh the page to try again.
      </p>}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalShell operational><div role="status" className="space-y-3 pt-5">
    <p>Loading notifications</p><Skeleton className="h-28 w-full motion-reduce:animate-none" />
  </div></PortalShell>}><Content {...props} /></Suspense>;
}
