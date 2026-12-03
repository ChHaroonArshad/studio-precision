import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { RetentionWorkspace } from "@/components/retention/workspace";
import { Skeleton } from "@/components/ui/skeleton";
import { requireGymRole } from "@/lib/auth/gym-access";
import { retentionFilters, retentionViews } from "@/lib/retention/model";

export const metadata: Metadata = { title: "Retention insights", robots: { index: false } };
type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const q = await searchParams;
  const view = z.enum(retentionViews).safeParse(q.view).data ?? "people";
  const signal = z.enum(retentionFilters).safeParse(q.signal).data ?? "attention";
  const search = typeof q.q === "string" ? q.q.trim().slice(0, 100) : "";
  const page = typeof q.page === "string" && /^[1-9]\d{0,3}$/.test(q.page) ? Math.min(Number(q.page), 1001) : 1;
  return <RetentionWorkspace membership={access.membership} supabase={access.supabase} query={{ view, signal, search, page }} />;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalShell operational><div className="mt-5 space-y-4" role="status" aria-busy="true">
    <p className="text-sm font-semibold text-sage-deep">Loading retention insights</p>
    <Skeleton className="h-28 rounded-2xl motion-reduce:animate-none" /><Skeleton className="h-36 rounded-2xl motion-reduce:animate-none" />
  </div></PortalShell>}><Content {...props} /></Suspense>;
}
