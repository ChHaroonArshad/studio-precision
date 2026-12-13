import { ArrowRight, Check, Dumbbell } from "lucide-react";
import Link from "next/link";
import { CoachingPanel } from "@/components/coaching/coaching-panel";

import { workoutAction } from "@/app/(portal)/gyms/[gymId]/[portal]/workouts/actions";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref, type GymRole } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { mediaEnabled } from "@/lib/exercise-media/storage";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { type PrescribedExercise, type Workout, type WorkoutSet, workoutsHref, workoutStatus } from "@/lib/workouts/model";
import { readWorkouts, readWorkoutSets } from "@/lib/workouts/read";

import { ExerciseCard } from "./exercise-card";
import { PrivateExerciseMedia } from "./private-media";
import { workoutField, WorkoutField, WorkoutForm } from "./forms";
import { WorkoutNotice, WorkoutReadFailure, WorkoutStatus } from "./workspace";

function ExercisePrescription({ exercise, logs, gymId, role, workout, canRecord }: {
  exercise: PrescribedExercise; logs: WorkoutSet[]; gymId: string; role: GymRole; workout: Workout; canRecord: boolean;
}) {
  const unit = exercise.kind === "timed" ? "sec" : "reps";
  const saved = new Set(logs.map(row => row.set_number));
  const nextSet = Array.from({ length: exercise.sets }, (_, index) => index + 1).find(set => !saved.has(set));
  return <ExerciseCard exercise={exercise}>
    {mediaEnabled() && exercise.media?.filter(asset => asset.kind !== "thumbnail" || !exercise.media?.some(item => item.kind === "photo")).map(asset =>
      <PrivateExerciseMedia key={asset.id} src={gymPortalHref(gymId, role) + "/workouts/media/" + asset.id + "?workout=" + workout.id}
        kind={asset.kind} description={asset.description} />)}
    <dl className="grid grid-cols-3 gap-2 rounded-xl bg-sage-soft/70 p-3 text-sm tabular-nums">
      <div><dt className="text-xs font-bold text-muted-foreground">Sets</dt><dd className="font-extrabold">{exercise.sets}</dd></div>
      <div><dt className="text-xs font-bold text-muted-foreground">Target</dt><dd className="font-extrabold">{exercise.target} {unit}</dd></div>
      <div><dt className="text-xs font-bold text-muted-foreground">Rest</dt><dd className="font-extrabold">{exercise.rest_seconds} sec</dd></div>
    </dl>
    {exercise.weight_kg !== null ? <p className="text-sm font-bold text-sage-deep">Prescribed weight {exercise.weight_kg} kg</p> : null}
    {exercise.notes ? <p className="border-l-2 border-gold bg-background/70 px-3 py-2 text-sm whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]"><strong className="text-foreground">Trainer cue</strong><br />{exercise.notes}</p> : null}
    {logs.length ? <ul aria-label={`Recorded sets for ${exercise.name}`} className="space-y-1">
      {logs.map(log => <li key={log.set_number} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm tabular-nums">
        <Check aria-hidden="true" className="size-4 text-sage-deep" /><strong>Set {log.set_number}</strong> {log.performed} {unit}{log.weight_kg !== null ? ` · ${log.weight_kg} kg` : ""}
      </li>)}
    </ul> : null}
    {canRecord && nextSet ? <div className="border-t border-border pt-3">
      <WorkoutForm action={workoutAction.bind(null,gymId,"member",{kind:"record",id:workout.id,position:exercise.position,set:nextSet})} label={`Log set ${nextSet}`} secondary>
        <div className="grid grid-cols-2 gap-3">
          <WorkoutField label={unit === "sec" ? "Seconds performed" : "Reps performed"}>
            <input className={workoutField} name="performed" type="number" min={1} max={unit === "sec" ? 3600 : 999} defaultValue={exercise.target} required />
          </WorkoutField>
          <WorkoutField label="Weight used (kg)"><input className={workoutField} name="weight" inputMode="decimal" pattern="[0-9]{1,4}([.][0-9]{1,2})?" placeholder="Optional" /></WorkoutField>
        </div>
      </WorkoutForm>
    </div> : canRecord ? <p className="flex items-center gap-2 rounded-lg bg-sage-soft px-3 py-2 text-sm font-bold text-sage-deep" role="status">
      <Check aria-hidden="true" className="size-4 shrink-0" />All sets recorded
    </p> : null}
  </ExerciseCard>;
}

function WorkoutProgress({ workout, logs, gymId, role }: { workout: Workout; logs: WorkoutSet[]; gymId: string; role: GymRole }) {
  const total = workout.prescription.reduce((sum,item) => sum + item.sets,0);
  const status = workoutStatus(workout);
  return <Card className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-2xl p-4 sm:p-5">
    <div className="min-w-0 flex-1 basis-52">
      <PanelHeading title="Session progress" icon={<Check aria-hidden="true" />} />
      <p className="mt-1 text-sm font-semibold text-muted-foreground" role="status">{logs.length} of {total} sets logged</p>
      <div role="progressbar" aria-label="Sets logged" aria-valuenow={logs.length} aria-valuemin={0} aria-valuemax={total} className="mt-2 h-2 max-w-lg overflow-hidden rounded-full bg-sage-soft">
        <div className="h-full rounded-full bg-sage-deep" style={{width:`${logs.length / total * 100}%`}} />
      </div>
    </div>
    {role === "member" && status === "Ready to train" ? <WorkoutForm action={workoutAction.bind(null,gymId,role,{kind:"complete",id:workout.id})} label="Complete workout" disabled={logs.length !== total} /> : null}
    {role !== "member" && !workout.ended_at && !workout.completed_at ? <div className="flex flex-wrap items-start gap-2">
      {role === "trainer" ? <Button asChild variant="secondary"><Link prefetch={false} href={workoutsHref(gymId,role,{view:"assignments",member:workout.member_id,replace:workout.id})}>Replace workout<ArrowRight aria-hidden="true" /></Link></Button> : null}
      <WorkoutForm action={workoutAction.bind(null,gymId,role,{kind:"end",id:workout.id})} label="End workout" secondary />
    </div> : null}
  </Card>;
}

export async function WorkoutDetail({ membership,supabase,workoutId,coachingBefore }: {
  membership: GymMembership; supabase: AuthenticatedUser["supabase"]; workoutId: string; coachingBefore?: string;
}) {
  const { gymId,gymName,role } = membership;
  const result = await readWorkouts(supabase,gymId,{ id:workoutId });
  const workout = result.kind === "ready" ? result.rows[0] : undefined;
  const logs = workout ? await readWorkoutSets(supabase,gymId,workout.id) : null;
  return <PortalShell gymId={gymId} backHref={workoutsHref(gymId,role,{view:"assignments",member:role === "trainer" ? workout?.member_id : undefined})} backLabel="Back to workouts" operational>
    <OperationHeader gym={gymName} title={workout?.title ?? "Workout details"} emblem={<Dumbbell />}
      detail={workout ? <span className="flex flex-wrap items-center gap-2"><WorkoutStatus workout={workout} />
        <time dateTime={workout.scheduled_on}>Starts {formatMembershipDate(workout.scheduled_on)}</time>
        {workout.ends_on?<time dateTime={workout.ends_on}>Target end {formatMembershipDate(workout.ends_on)}</time>:null}
      </span> : undefined} />
    <div className="mt-5 space-y-4">
      {result.kind !== "ready" ? <WorkoutReadFailure kind={result.kind} /> : !workout ? <WorkoutNotice title="Workout not available" description="Open a workout from your authorized workout list." /> : <>
        {workout.training_goal||workout.plan_weeks||workout.schedule_notes?<Card className="space-y-2 rounded-2xl p-4 sm:p-5">
          <PanelHeading title="Training plan" icon={<Dumbbell aria-hidden="true" />} />
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            {workout.training_goal?<div><dt className="font-bold">Goal</dt><dd className="[overflow-wrap:anywhere]">{workout.training_goal}</dd></div>:null}
            {workout.plan_weeks?<div><dt className="font-bold">Planned duration</dt><dd>{workout.plan_weeks} {workout.plan_weeks===1?"week":"weeks"}</dd></div>:null}
            {workout.schedule_notes?<div><dt className="font-bold">Schedule</dt><dd className="[overflow-wrap:anywhere]">{workout.schedule_notes}</dd></div>:null}
          </dl>
        </Card>:null}
        {workout.notes ? <Card className="space-y-2 rounded-2xl p-4 sm:p-5"><PanelHeading title="Trainer notes" icon={<Dumbbell aria-hidden="true" />} /><p className="text-sm whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{workout.notes}</p></Card> : null}
        {logs?.kind === "ready" ? <WorkoutProgress workout={workout} logs={logs.rows} gymId={gymId} role={role} /> : logs ? <WorkoutReadFailure kind={logs.kind} /> : null}
        {role === "trainer" || role === "member" ? <CoachingPanel context={{ gymId, role, memberId: workout.member_id, workoutId }} supabase={supabase}
          historyHref={gymPortalHref(gymId, role) + "/workouts/" + workoutId} before={coachingBefore} /> : null}
        <section aria-labelledby="workout-prescription">
          <PanelHeading id="workout-prescription" title="Exercise prescription" detail="Exercises are presented in training order." icon={<Dumbbell aria-hidden="true" />} />
          <ol className="mt-3 grid min-w-0 gap-4 md:grid-cols-2">{workout.prescription.map((exercise,index) => <li key={exercise.position} className="min-w-0">
            {/* // MOTION: Stagger the first prescription cards using the shared reduced-motion-aware reveal. */}
            <OperationReveal className="h-full" delay={Math.min(index,4)*0.04}>
              <ExercisePrescription exercise={exercise} logs={logs?.kind === "ready" ? logs.rows.filter(row => row.position === exercise.position) : []}
                gymId={gymId} role={role} workout={workout} canRecord={logs?.kind === "ready" && role === "member" && workoutStatus(workout) === "Ready to train"} />
            </OperationReveal>
          </li>)}</ol>
        </section>
      </>}
    </div>
  </PortalShell>;
}
