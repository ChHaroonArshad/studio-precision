import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { TrainerPageLoading, TrainerRoster } from "@/components/trainers/trainer-pages";
import { requireGymRole } from "@/lib/auth/gym-access";
import { trainerPage } from "@/lib/trainers/routes";

export const metadata: Metadata = { title: "Trainers", robots: { index: false } };

type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<{ page?: string | string[] }> };

async function RosterContent({ params, searchParams }: Props) {
  await connection();
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const { page } = await searchParams;
  return <TrainerRoster membership={access.membership} supabase={access.supabase} page={trainerPage(page)} />;
}

export default function TrainersPage(props: Props) {
  return <Suspense fallback={<TrainerPageLoading />}><RosterContent {...props} /></Suspense>;
}
