import { ArrowUpRight, Dumbbell } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { workoutHref, workoutsHref, workoutStatus } from "@/lib/workouts/model";
import { readNextWorkouts } from "@/lib/workouts/read";

export async function MemberWorkoutOverview({ gymId,supabase }: { gymId: string; supabase: AuthenticatedUser["supabase"] }) {
  const result = await readNextWorkouts(supabase,gymId);
  const detail = result.kind === "ready"
    ? result.rows.length ? "Open a session to see your prescription and record sets." : "New assignments from your trainer will appear here."
    : result.kind === "pending" ? "Workouts will appear after database activation." : "Workout information is temporarily unavailable.";
  return <section id="workouts" aria-labelledby="member-workouts-title" className="scroll-mt-24" tabIndex={-1}>
    <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
      <PanelHeading id="member-workouts-title" title="Assigned workouts" detail={detail} icon={<Dumbbell aria-hidden="true" />} />
      {result.kind === "ready" && result.rows.length ? <ul className="grid gap-2 sm:grid-cols-2">
        {result.rows.map(workout => <li key={workout.id} className="min-w-0">
          <Link className="group block rounded-xl border border-border bg-surface-raised p-3 transition-colors hover:border-sage hover:bg-sage-soft/50" href={workoutHref(gymId,"member",workout.id)} prefetch={false}>
            <div className="flex items-start justify-between gap-2"><strong className="text-sm [overflow-wrap:anywhere]">{workout.title}</strong><ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-sage-deep" /></div>
            <p className="mt-1 text-xs font-semibold text-muted-foreground"><time dateTime={workout.scheduled_on}>{formatMembershipDate(workout.scheduled_on)}</time> · {workoutStatus(workout)}</p>
          </Link>
        </li>)}
      </ul> : null}
      <Button asChild variant="secondary"><Link href={workoutsHref(gymId,"member")} prefetch={false}>Open workouts<ArrowUpRight aria-hidden="true" /></Link></Button>
    </Card>
  </section>;
}
