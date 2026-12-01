import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { WorkoutLoading, WorkoutWorkspace, type WorkoutQuery } from "@/components/workouts/workspace";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export const metadata: Metadata = { title: "Workouts", robots: { index: false } };

type Props = { params: Promise<{ gymId: string; portal: string }>; searchParams: Promise<WorkoutQuery> };

async function Content({ params, searchParams }: Props) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role) notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  return <WorkoutWorkspace {...access} query={await searchParams} />;
}

export default function WorkoutsPage(props: Props) {
  return <Suspense fallback={<WorkoutLoading />}><Content {...props} /></Suspense>;
}
