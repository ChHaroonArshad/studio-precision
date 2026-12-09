import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { BillingLoading,BillingReceipt,type BillingQuery } from "@/components/billing/workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export const metadata:Metadata={title:"Payment receipt",robots:{index:false}};
type Props={params:Promise<{gymId:string;portal:string;entryId:string}>;searchParams:Promise<BillingQuery>};

async function Content({params,searchParams}:Props) {
  await connection();
  const {gymId,portal,entryId}=await params;
  const role=roleForPortal(portal);
  if(!role||role==="trainer"||!z.uuid().safeParse(entryId).success) notFound();
  const access=await requireGymRole(gymId,role);
  return access.kind==="authorized"?<BillingReceipt {...access} entryId={entryId} query={await searchParams} />:
    <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
}

export default function Page(props:Props) {
  return <Suspense fallback={<BillingLoading />}><Content {...props} /></Suspense>;
}
