import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { MemberContactPanel } from "@/components/members/member-contact-panel";
import { MemberDashboardMemberships } from "@/components/memberships/member-dashboard-memberships";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { readMemberDashboard } from "@/lib/memberships/member-dashboard";
import { membershipHistoryPage } from "@/lib/memberships/read";

export const metadata:Metadata={title:"My membership",robots:{index:false}};
type Props={params:Promise<{gymId:string}>;searchParams:Promise<{membershipPage?:string|string[]}>};

async function Content({params,searchParams}:Props) {
  await connection();
  const {gymId}=await params;
  const access=await requireGymRole(gymId,"member");
  if(access.kind!=="authorized") return <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
  const page=membershipHistoryPage((await searchParams).membershipPage);
  const workspace=gymPortalHref(gymId,"member");
  const data=await readMemberDashboard(access.supabase,gymId,page,true);
  return <PortalShell gymId={gymId} backHref={workspace} backLabel="Back to workspace" operational>
    <OperationHeader gym={access.membership.gymName} title="My membership" emblem={<Ticket />}
      detail="Review your current term, upcoming renewal, and past membership records." />
    <div className="mt-5"><MemberDashboardMemberships data={data} href={workspace+"/membership"} page={page} detail /></div>
    {data.kind === "ready" ? <div className="mt-5">
      <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading contact details…</p>}>
        <MemberContactPanel supabase={access.supabase} gymId={access.membership.gymId} memberId={data.memberId} />
      </Suspense>
    </div> : null}
  </PortalShell>;
}

export default function Page(props:Props) {
  return <Suspense fallback={<div className="mx-auto max-w-6xl p-4" role="status" aria-busy="true">
    <span className="sr-only">Loading membership</span>
    <Skeleton className="h-40 w-full motion-reduce:animate-none" />
  </div>}><Content {...props} /></Suspense>;
}
