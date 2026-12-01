import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { WorkoutDetail } from "@/components/workouts/detail";
import { WorkoutLoading } from "@/components/workouts/workspace";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export const metadata: Metadata = { title: "Workout details", robots: { index: false } };

type Props = { params: Promise<{ gymId: string; portal: string; workoutId: string }> };

async function Content({ params }: Props) {
  await connection();
  const { gymId, portal, workoutId } = await params;
  const role = roleForPortal(portal);
  if (!role || !z.uuid().safeParse(workoutId).success) notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  return <WorkoutDetail {...access} workoutId={workoutId} />;
}

export default function WorkoutDetailsPage(props: Props) {
  return <Suspense fallback={<WorkoutLoading />}><Content {...props} /></Suspense>;
}
