import { UserRoundCheck } from "lucide-react";
import Link from "next/link";

import { changePrimaryTrainer } from "@/app/(portal)/gyms/[gymId]/admin/trainers/actions";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { readAssignableTrainers, readTrainerAssignments } from "@/lib/trainers/read";
import { trainerDetailsHref, trainerLabel } from "@/lib/trainers/routes";

import { TrainerAssignmentForm } from "./assignment-form";

export function TrainerAssignmentLoading() {
  return <Card className="space-y-3 rounded-2xl p-4 sm:p-6" aria-busy="true">
    <p className="text-sm text-muted-foreground" role="status">Loading primary trainer…</p>
    <Skeleton className="h-12 w-full motion-reduce:animate-none" />
  </Card>;
}

export async function TrainerAssignmentPanel({ supabase, gymId, memberId, active, profileHref }: {
  supabase: AuthenticatedUser["supabase"];
  gymId: string;
  memberId: string;
  active: boolean;
  profileHref: string;
}) {
  const [assignment, trainers] = await Promise.all([
    readTrainerAssignments(supabase, gymId, { memberId, limit: 1 }),
    active ? readAssignableTrainers(supabase, gymId) : null,
  ]);
  const current = assignment.kind === "ready" ? assignment.rows[0] : undefined;
  const trainerId = current?.trainer_id ?? null;
  const options = trainers?.kind === "ready" ? trainers.rows.map(row => ({ id: row.trainer_id, label: trainerLabel(row.trainer_name, row.trainer_id) })) : [];

  return (
    <OperationReveal delay={0.1}>
      <Card className="space-y-4 rounded-2xl p-4 sm:p-6" id="primary-trainer-panel">
        <PanelHeading id="trainer-assignment-heading" title="Primary trainer" icon={<UserRoundCheck aria-hidden="true" />} />
        {assignment.kind !== "ready" ? (
          <p className="rounded-xl bg-background/70 p-3 text-sm text-muted-foreground" role="status">
            {assignment.kind === "pending" ? "Trainer assignments are awaiting database activation." : "The trainer assignment could not be loaded. Reload to try again."}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sage/20 bg-sage-soft/65 px-3 py-2.5 text-sm font-bold text-sage-deep">
              {trainerId ? <Link className="min-w-0 rounded-sm underline-offset-4 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
                href={trainerDetailsHref(gymId, trainerId)} prefetch={false}>{trainerLabel(current?.trainer_name ?? null, trainerId)}</Link> : "No trainer assigned"}
              {current?.trainer_status === "revoked" || (trainerId && !current?.trainer_status)
                ? <Badge variant="gold">{current?.trainer_status === "revoked" ? "Revoked" : "Unavailable"}</Badge> : null}
            </div>
            {trainers && trainers.kind !== "ready" ? <p className="text-sm text-muted-foreground" role="status">Active trainers could not be loaded. Reload to choose a trainer.</p> : null}
            <TrainerAssignmentForm action={changePrimaryTrainer.bind(null, gymId, memberId, current?.assignment_id ?? null, trainerId)}
              options={options} active={active} current={trainerId} permalink={profileHref} />
          </>
        )}
      </Card>
    </OperationReveal>
  );
}
