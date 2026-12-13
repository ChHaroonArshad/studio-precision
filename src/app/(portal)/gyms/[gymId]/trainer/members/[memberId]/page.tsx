import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { TrainerMemberDetails, TrainerPageLoading } from "@/components/trainers/trainer-pages";
import { requireGymRole } from "@/lib/auth/gym-access";
import { coachingCursor } from "@/lib/coaching/model";

export const metadata: Metadata = { title: "Assigned member", robots: { index: false } };

type Props = { params: Promise<{ gymId: string; memberId: string }>; searchParams: Promise<{ coachingBefore?: string | string[] }> };

async function DetailContent({ params, searchParams }: Props) {
  await connection();
  const { gymId, memberId } = await params;
  const access = await requireGymRole(gymId, "trainer");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  if (!z.uuid().safeParse(memberId).success) notFound();
  return <TrainerMemberDetails membership={access.membership} supabase={access.supabase} memberId={memberId}
    coachingBefore={coachingCursor.safeParse((await searchParams).coachingBefore).data} />;
}

export default function AssignedMemberPage(props: Props) {
  return <Suspense fallback={<TrainerPageLoading />}><DetailContent {...props} /></Suspense>;
}
