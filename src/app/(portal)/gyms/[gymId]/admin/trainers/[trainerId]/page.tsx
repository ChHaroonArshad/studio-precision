import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { AdminTrainerDetails, TrainerPageLoading } from "@/components/trainers/trainer-pages";
import { requireGymRole } from "@/lib/auth/gym-access";
import { trainerPage, trainerWorkloadMonth } from "@/lib/trainers/routes";

export const metadata: Metadata = { title: "Trainer assignments", robots: { index: false } };

type Props = { params: Promise<{ gymId: string; trainerId: string }>; searchParams: Promise<{ page?: string | string[]; history?: string | string[]; month?: string | string[] }> };

async function DetailContent({ params, searchParams }: Props) {
  await connection();
  const { gymId, trainerId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  if (!z.uuid().safeParse(trainerId).success) notFound();
  const query = await searchParams;
  return <AdminTrainerDetails membership={access.membership} supabase={access.supabase} page={trainerPage(query.page)}
    trainerId={trainerId} history={query.history === "1"} month={trainerWorkloadMonth(query.month)} />;
}

export default function TrainerDetailsPage(props: Props) {
  return <Suspense fallback={<TrainerPageLoading />}><DetailContent {...props} /></Suspense>;
}
