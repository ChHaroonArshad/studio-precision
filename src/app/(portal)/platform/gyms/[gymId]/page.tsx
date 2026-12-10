import { Activity, Building2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card } from "@/components/ui/card";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readPlatformAccess, readPlatformGymDetail } from "@/lib/platform/access";
import { parsePlatformDirectory, platformDirectorySearch } from "@/lib/platform/model";

export const metadata: Metadata = { title: "Gym details", robots: { index: false, follow: false } };
type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const readableLabel = (value: string) => value.replaceAll("_", " ").replace(/^./, char => char.toUpperCase());
const utc = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

async function GymDetail({ params, searchParams }: Props) {
  await connection();
  const user = await requireAuthenticatedUser();
  const access = user.kind === "authenticated" ? await readPlatformAccess(user) : null;
  if (access?.kind === "step_up") redirect("/platform");
  const { gymId } = await params;
  if (!z.uuid().safeParse(gymId).success) notFound();
  const result = user.kind === "authenticated" && access?.kind === "ready" && access.permissions.includes("overview")
    ? await readPlatformGymDetail(user, gymId.toLowerCase()) : null;
  if (result?.kind === "missing") notFound();
  const query = result?.kind === "ready" ? await searchParams : {};
  const filters = parsePlatformDirectory(query);
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,2}$/.test(query.page) ? Math.min(101, Number(query.page)) : 1;
  const returnQuery = filters ? platformDirectorySearch(search, page, filters) : "";
  return <PortalShell backHref={"/platform" + returnQuery} backLabel="Platform workspace" operational>
    <OperationHeader compact gym="Platform administration" title={result?.kind === "ready" ? result.gym.name : "Gym details"}
      detail="Review tenant status, onboarding and authorized platform activity." emblem={<Building2 />} />
    {result?.kind === "ready" ? <div className="mt-5 grid gap-4 lg:grid-cols-2">
      <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-6">
        <PanelHeading title="Tenant record" icon={<Building2 aria-hidden="true" />} />
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {[
            ["Gym identifier", result.gym.slug], ["Status", readableLabel(result.gym.status)],
            ["Onboarding", readableLabel(result.gym.onboarding)],
            ["Active workspace memberships", result.gym.memberships],
            ["Created (UTC)", utc.format(new Date(result.gym.created_at))],
            ["Last updated (UTC)", utc.format(new Date(result.gym.updated_at))],
            ...(result.gym.initial_admin_email ? [["First Admin invitation", result.gym.initial_admin_email]] : []),
          ].map(([label, value]) => <div key={label} className="min-w-0">
            <dt className="font-bold text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-semibold [overflow-wrap:anywhere]">{value}</dd>
          </div>)}
        </dl>
      </Card>
      {result.gym.activity !== null && <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-6">
        <PanelHeading title="Recent platform activity" icon={<Activity aria-hidden="true" />} />
        {result.gym.activity.length ? <ul className="divide-y divide-border">
          {result.gym.activity.map(event => <li key={event.id} className="py-2.5 text-sm">
            <p className="font-bold">{readableLabel(event.action)}</p>
            <time className="text-muted-foreground" dateTime={event.occurred_at}>{utc.format(new Date(event.occurred_at))} UTC</time>
            {event.reason_code && <p className="text-muted-foreground">{readableLabel(event.reason_code)}</p>}
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">No platform activity recorded for this gym.</p>}
      </Card>}
    </div> : <Card className="mt-5 rounded-2xl p-5">
      <p role="status" className="text-sm">{result?.kind === "unavailable" || user.kind === "unavailable" || access?.kind === "unavailable"
        ? "Gym details are temporarily unavailable." : "Platform gym access denied."}</p>
    </Card>}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<p role="status" className="p-5 text-sm text-muted-foreground">Loading gym details…</p>}>
    <GymDetail {...props} />
  </Suspense>;
}
