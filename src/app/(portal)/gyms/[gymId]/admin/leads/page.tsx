import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { CrmWorkspace } from "@/components/crm/workspace";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { requireGymRole } from "@/lib/auth/gym-access";
import { crmViews, referralStates, stages } from "@/lib/crm/model";
import Loading from "./loading";

export const metadata: Metadata = { title: "Leads & referrals", robots: { index: false } };
type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const query = await searchParams;
  const view = z.enum(crmViews).safeParse(query.view).data ?? "pipeline";
  const stage = (view === "pipeline" ? z.enum(stages).safeParse(query.stage).data
    : view === "referrals" ? z.enum(referralStates).safeParse(query.stage).data
      : view === "followups" && query.stage === "due" ? "due" : undefined) ?? "";
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page) ? Math.min(Number(query.page), 1001) : 1;
  return <CrmWorkspace membership={access.membership} supabase={access.supabase} filter={{ view, stage, search, page }} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<Loading />}><Content {...props} /></Suspense>;
}
