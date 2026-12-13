import type { Metadata } from "next";
import { Apple } from "lucide-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { NutritionWorkspace } from "@/components/nutrition/workspace";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { diarySchema, librarySchema, nutritionWeekSchema, plansSchema } from "@/lib/nutrition/model";

export const metadata: Metadata = { title: "Nutrition", robots: { index: false } };

type Props = {
  params: Promise<{ gymId: string; portal: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const scalar = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
const uuid = z.uuid();

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role) notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;

  const { gymId: gym, gymName } = access.membership;
  const href = gymPortalHref(gym, role);
  const q = await searchParams;
  const view = q.view === "foods" ? "foods" : q.view === "plans" && role !== "member" ? "plans"
    : q.view === "diary" && role !== "gym_admin" ? "diary" : role === "member" ? "diary" : "foods";
  const query = scalar(q.q).trim().slice(0, 100);
  const page = /^\d{1,3}$/.test(scalar(q.page)) ? Math.min(201, Math.max(1, Number(q.page))) : 1;
  const archived = q.archived === "1" && role !== "member";
  const { data, error } = await access.supabase.rpc("nutrition_board", {
    p_gym: gym, p_role: role, p_view: view, p_query: query, p_archived: archived, p_offset: (page - 1) * 12,
    p_plan: uuid.safeParse(q.plan).data ?? null,
    p_version: /^\d{1,5}$/.test(scalar(q.version)) ? Number(q.version) : null,
    p_member: uuid.safeParse(q.member).data ?? null, p_day: z.iso.date().safeParse(q.day).data ?? null,
  });
  const result = view === "foods" ? librarySchema.safeParse(data)
    : view === "plans" ? plansSchema.safeParse(data) : diarySchema.safeParse(data);
  let week;
  if (!error && role==="member" && view==="diary") {
    const diary=diarySchema.safeParse(data);
    if (diary.success && diary.data.member && diary.data.day<=diary.data.today) {
      const summary=await access.supabase.rpc("nutrition_self_week",{p_gym:gym,p_through:diary.data.day});
      week=summary.error ? null : nutritionWeekSchema.safeParse(summary.data).data ?? null;
    }
  }

  return <PortalShell gymId={gym} operational backHref={href} backLabel="Back to workspace">
    <OperationHeader gym={gymName} title="Nutrition" emblem={<Apple aria-hidden="true" />}
      detail="Explore the gym’s food library and build practical habits around training." />
    {!error && result.success
      ? <NutritionWorkspace data={result.data} gym={gym} role={role} view={view} href={href + "/nutrition"}
        search={query} archived={archived} page={page} week={week} />
      : <p role="alert" className="mt-5 rounded-xl border border-border bg-surface-raised p-5">
        Nutrition is currently unavailable. Refresh the page to try again.
      </p>}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<PortalShell operational><div className="space-y-4" role="status">
    <p>Loading nutrition</p><Skeleton className="h-28 w-full motion-reduce:animate-none" />
  </div></PortalShell>}><Content {...props} /></Suspense>;
}
