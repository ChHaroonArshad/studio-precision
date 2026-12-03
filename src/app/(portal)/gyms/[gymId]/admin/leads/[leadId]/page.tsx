import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { LeadDetail } from "@/components/crm/lead-detail";
import { CrmUnavailable } from "@/components/crm/workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { requireGymRole } from "@/lib/auth/gym-access";
import { crmHref, detailSchema } from "@/lib/crm/model";
import { readCrm } from "@/lib/crm/read";
import Loading from "../loading";

export const metadata: Metadata = { title: "Lead profile", robots: { index: false } };
type Props = { params: Promise<{ gymId: string; leadId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId, leadId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  if (!z.uuid().safeParse(leadId).success) notFound();
  const query = await searchParams;
  const page = typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page) ? Math.min(Number(query.page), 1001) : 1;
  const { gymId: gym, gymName } = access.membership;
  const result = await readCrm(access.supabase, gym, "detail", detailSchema, { lead: leadId, page });
  if (result.kind === "missing") notFound();
  if (result.kind !== "ready") return <PortalShell gymId={gym} operational backHref={crmHref(gym)} backLabel="Back to leads">
    <CrmUnavailable pending={result.kind === "pending"} />
  </PortalShell>;
  return <LeadDetail gym={gym} gymName={gymName} value={result.data} page={page} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<Loading />}><Content {...props} /></Suspense>;
}
