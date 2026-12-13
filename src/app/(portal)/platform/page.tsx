import { ShieldCheck, ShieldEllipsis } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { MfaForm } from "@/components/platform/forms";
import { PlatformWorkspace } from "@/components/platform/workspace";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readPlatformAccess, readPlatformDashboard } from "@/lib/platform/access";
import { parsePlatformDirectory } from "@/lib/platform/model";
import { verifyPlatformMfa } from "./actions";

export const metadata: Metadata = { title: "Platform workspace", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<Record<string,string|string[]|undefined>> };

async function PlatformContent({ searchParams }: Props) {
  await connection();
  const user = await requireAuthenticatedUser();
  const access = user.kind === "authenticated" ? await readPlatformAccess(user) : { kind: "unavailable" } as const;
  if (user.kind === "authenticated" && access.kind === "ready") {
    const query=await searchParams;
    const { q, page } = query;
    const search = typeof q === "string" ? q.trim().slice(0,80) : "";
    const pageNumber = typeof page === "string" && /^[1-9]\d{0,2}$/.test(page) ? Math.min(Number(page),101) : 1;
    const filters=parsePlatformDirectory(query);
    const [dashboard, identities]=await Promise.all([filters?readPlatformDashboard(user,search,pageNumber,filters):null,
      user.supabase.rpc("platform_registered_count",{},{get:true})]);
    if (dashboard?.kind==="ready"&&filters) return <PlatformWorkspace data={dashboard.data} permissions={access.permissions}
      search={search} page={pageNumber} filters={filters} identities={!identities.error&&Number.isSafeInteger(identities.data)&&identities.data>=0?identities.data:null} />;
    if (!filters||dashboard?.kind==="invalid") return <>
      <OperationHeader gym="Platform administration" title="Gym directory" detail="Review and update the directory filters." emblem={<ShieldCheck />} />
      <Card className="mt-5 space-y-2 p-4">
        <p role="alert" className="text-sm font-bold">Choose a supported status and sort order and a period up to 366 days ending on or before today in UTC.</p>
        <Link href="/platform" prefetch={false} className="text-sm underline underline-offset-4">Reset directory filters</Link>
      </Card>
    </>;
  }
  return <>
    <OperationHeader gym="Platform administration" title={access.kind === "step_up" ? "Verify your identity" : "Platform access"} emblem={<ShieldCheck />}
      detail={access.kind === "step_up" ? "Use the authenticator assigned to your platform account." : "Access requires an authorized platform account."} />
    <Card className="mt-5 max-w-xl space-y-4 rounded-2xl p-5 sm:p-6">
      {access.kind === "step_up" ? <>
        <PanelHeading title="Security check" detail="Enter the current code from your verified authenticator." icon={<ShieldEllipsis aria-hidden="true" />} />
        <MfaForm action={verifyPlatformMfa} />
      </> : <p role="status" className="text-sm font-semibold">
        {access.kind === "denied" ? "Platform workspace access denied." : access.kind === "pending"
          ? "The platform workspace is awaiting database activation." : "The platform workspace is temporarily unavailable. Try again shortly."}
      </p>}
    </Card>
  </>;
}

export default function PlatformPage(props: Props) {
  return <PortalShell operational>
    <Suspense fallback={<div className="mt-4 grid gap-4" aria-busy="true">
      <p role="status" className="text-sm font-semibold text-muted-foreground">Loading platform workspace…</p>
      <Skeleton className="h-32 rounded-2xl motion-reduce:animate-none" /><Skeleton className="h-48 rounded-2xl motion-reduce:animate-none" />
    </div>}><PlatformContent {...props} /></Suspense>
  </PortalShell>;
}
