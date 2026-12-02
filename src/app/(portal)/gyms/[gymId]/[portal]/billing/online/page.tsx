import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";

import { BillingLoading, type BillingQuery } from "@/components/billing/workspace";
import { OnlinePaymentWorkspace } from "@/components/billing/online-workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export const metadata: Metadata = { title: "Online payments", robots: { index: false } };
type Props = { params: Promise<{ gymId: string; portal: string }>; searchParams: Promise<BillingQuery> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role || role === "trainer") notFound();
  const access = await requireGymRole(gymId, role);
  return access.kind === "authorized"
    ? <OnlinePaymentWorkspace {...access} query={await searchParams} />
    : <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<BillingLoading />}><Content {...props} /></Suspense>;
}
