import { randomUUID } from "node:crypto";
import { ArrowUpRight, CalendarDays, ClipboardList, Dumbbell, Layers3, Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { workoutAction } from "@/app/(portal)/gyms/[gymId]/[portal]/workouts/actions";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { memberProfileHref } from "@/lib/members/directory-filters";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { readTrainerAssignments } from "@/lib/trainers/read";
import { workoutHref, workoutPageSize, workoutsHref, workoutStatus,type Workout } from "@/lib/workouts/model";
import { readExercises, readTemplate, readTemplateItems, readTemplates, readWorkouts } from "@/lib/workouts/read";

import { ExerciseCard } from "./exercise-card";
import { PrescriptionBuilder, workoutField, WorkoutField, WorkoutForm } from "./forms";

type Context = {membership:GymMembership;userId:string;supabase:AuthenticatedUser["supabase"]};
export type WorkoutQuery = Record<string,string|string[]|undefined>;
const id=(value:unknown)=>{const parsed=z.uuid().safeParse(value);return parsed.success?parsed.data:undefined;};
const pageNumber=(value:unknown)=>typeof value==="string"&&/^[1-9]\d{0,5}$/.test(value)?Number(value):1;

export function WorkoutLoading() {
  return <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-8" aria-busy="true">
    <p className="text-sm font-bold text-muted-foreground" role="status">Loading workout workspace…</p>
    <Skeleton className="h-28 w-full rounded-2xl motion-reduce:animate-none" />
    <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" /><Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" /></div>
  </main>;
}

export function WorkoutNotice({title,description}:{title:string;description:string}) {
  return <Card className="min-w-0 rounded-2xl p-4 sm:p-5"><EmptyState className="rounded-xl bg-background/60" icon={<Dumbbell aria-hidden="true" className="size-5" />} title={title} description={description} /></Card>;
}

export function WorkoutReadFailure({kind}:{kind:"pending"|"unavailable"}) {
  return <WorkoutNotice title={kind==="pending"?"Workout setup pending":"Workout data unavailable"}
    description={kind==="pending"?"This environment is awaiting the workout database migration.":"Reload this page to try the request again."} />;
}

export function WorkoutStatus({workout}:{workout:Workout}) {
  const text=workoutStatus(workout);
  return <Badge className="rounded-full" variant={text==="Completed"||text==="Ready to train"?"sage":text==="Upcoming"?"gold":"neutral"}>{text}</Badge>;
}

function Pagination({page,hasNext,href}:{page:number;hasNext:boolean;href:(page:number)=>string}) {
  if (page===1&&!hasNext) return null;
  return <nav aria-label="Workout pages" className="mt-4 flex flex-wrap items-center justify-between gap-2">
    {page>1?<Button asChild variant="secondary"><Link href={href(page-1)} prefetch={false}>Previous</Link></Button>:null}
    <span className="text-sm font-bold text-muted-foreground tabular-nums">Page {page}</span>
    {hasNext?<Button asChild variant="secondary"><Link href={href(page+1)} prefetch={false}>Next</Link></Button>:null}
  </nav>;
}

async function Library({membership,supabase,page}:Context&{page:number}) {
  const {gymId,role}=membership;
  const entries=await readExercises(supabase,gymId,page);
  if (entries.kind!=="ready") return <WorkoutReadFailure kind={entries.kind} />;
  return <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.48fr)]">
    <section className="min-w-0 space-y-4" aria-labelledby="exercise-library-heading">
      <PanelHeading title="Exercise library" detail="Browse gym-approved movements and form cues." icon={<Dumbbell aria-hidden="true" />} id="exercise-library-heading" />
      {entries.rows.length ? <ul className="grid min-w-0 gap-3 sm:grid-cols-2">{entries.rows.slice(0,workoutPageSize).map((exercise,index)=><li key={exercise.id} className="min-w-0">
        {/* // MOTION: Reveal exercise cards in a restrained sequence using the reduced-motion-aware operational reveal. */}
        <OperationReveal className="h-full" delay={Math.min(index,4)*0.04}><ExerciseCard exercise={exercise}>
          <Button asChild size="sm" variant="secondary"><Link prefetch={false}
            href={gymPortalHref(gymId, role) + "/workouts/library/" + exercise.id}>Manage media</Link></Button>
        </ExerciseCard></OperationReveal>
      </li>)}</ul>:<WorkoutNotice title="No exercises on this page" description="Add an exercise to build a shared library for this gym." />}
      <Pagination page={page} hasNext={entries.rows.length>workoutPageSize} href={next=>workoutsHref(gymId,role,{view:"library",page:next})} />
    </section>
    <OperationReveal delay={0.07}>
      <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
        <PanelHeading title="Add exercise" icon={<Plus aria-hidden="true" />} />
        <WorkoutForm action={workoutAction.bind(null,gymId,role,{kind:"exercise"})} label="Save exercise">
          <WorkoutField label="Exercise name"><input className={workoutField} name="name" required maxLength={100} placeholder="Goblet squat" /></WorkoutField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <WorkoutField label="Primary muscle group"><input className={workoutField} name="muscle" required maxLength={80} placeholder="Quadriceps" /></WorkoutField>
            <WorkoutField label="Equipment"><input className={workoutField} name="equipment" required maxLength={100} placeholder="Dumbbell or bodyweight" /></WorkoutField>
          </div>
          <WorkoutField label="Exercise type"><select name="kind" className={workoutField}><option value="reps">Repetitions</option><option value="timed">Timed duration</option></select></WorkoutField>
          <WorkoutField label="Instructions and form cues"><textarea className={workoutField} name="instructions" rows={4} required maxLength={3000} placeholder="Describe the setup and what to focus on." /></WorkoutField>
          <WorkoutField label="Approved image"><select name="image" className={workoutField}><option value="">Studio illustration</option><option value="studio-floor">Studio floor photograph</option></select></WorkoutField>
          <WorkoutField label="YouTube demo (optional)"><input className={workoutField} name="video" type="url" maxLength={500} placeholder="https://www.youtube.com/watch?v=…" /></WorkoutField>
        </WorkoutForm>
      </Card>
    </OperationReveal>
  </div>;
}

async function TemplateBuilder({membership,userId,supabase,edit}:Context&{edit:string}) {
  const {gymId,role}=membership;
  const selected=id(edit);
  if (role!=="trainer"||(!selected&&edit!=="new")) return null;
  const [library,template,items]=await Promise.all([readExercises(supabase,gymId),selected?readTemplate(supabase,gymId,selected):null,
    selected?readTemplateItems(supabase,gymId,selected):null]);
  if (library.kind!=="ready") return <WorkoutReadFailure kind={library.kind} />;
  if (template&&template.kind!=="ready") return <WorkoutReadFailure kind={template.kind} />;
  if (items&&items.kind!=="ready") return <WorkoutReadFailure kind={items.kind} />;
  const initial=template?.rows[0];
  if (selected&&initial?.author_id!==userId) return <WorkoutNotice title="Template unavailable" description="Choose a template you created in this gym." />;
  if (!library.rows.length) return <Card className="space-y-3 rounded-2xl p-4 sm:p-6">
    <PanelHeading title="Add a library exercise first" detail="Templates use movements from your gym’s exercise library." icon={<Dumbbell aria-hidden="true" />} />
    <Button asChild variant="secondary"><Link href={workoutsHref(gymId,role,{view:"library"})} prefetch={false}>Exercise library</Link></Button>
  </Card>;
  return <OperationReveal><Card className="space-y-4 rounded-2xl p-4 sm:p-6">
    <PanelHeading title={initial?"Edit workout template":"Build a workout template"}
      detail="Put exercises in training order and enter the prescription for each." icon={<ClipboardList aria-hidden="true" />} />
    <WorkoutForm action={workoutAction.bind(null,gymId,role,{kind:"template",id:initial?.id??null,revision:initial?.revision??null})} label="Save template">
      <WorkoutField label="Template name"><input className={workoutField} name="name" required maxLength={100} defaultValue={initial?.name} placeholder="Full Body" /></WorkoutField>
      <WorkoutField label="Workout notes"><textarea className={workoutField} name="notes" rows={3} maxLength={2000} defaultValue={initial?.notes} placeholder="Optional training notes for the member" /></WorkoutField>
      <PrescriptionBuilder key={edit+":"+(initial?.revision??0)} initial={items?.rows??[]} exercises={library.rows.map(({id,name,kind})=>({id,name,kind}))} />
    </WorkoutForm>
  </Card></OperationReveal>;
}

async function Templates({membership,userId,supabase,page,edit}:Context&{page:number;edit?:string}) {
  const {gymId,role}=membership;
  const result=await readTemplates(supabase,gymId,page);
  if (result.kind!=="ready") return <WorkoutReadFailure kind={result.kind} />;
  return <section className="space-y-4" aria-labelledby="workout-templates-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <PanelHeading title="Workout templates" detail="Build a session once and reuse it for assigned members." icon={<Layers3 aria-hidden="true" />} id="workout-templates-heading" />
      {role==="trainer"?<Button asChild variant="secondary"><Link href={workoutsHref(gymId,role,{view:"templates",page,edit:edit?undefined:"new"})} prefetch={false}>{edit?"Close builder":"New template"}<Plus aria-hidden="true" /></Link></Button>:null}
    </div>
    {edit?<TemplateBuilder membership={membership} userId={userId} supabase={supabase} edit={edit} />:null}
    {result.rows.length ? <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{result.rows.slice(0,workoutPageSize).map(template=><li key={template.id} className="min-w-0">
      <OperationReveal className="h-full"><Card className="flex h-full flex-col items-start gap-3 rounded-2xl p-4 sm:p-5">
        <Badge variant="gold" className="rounded-full">Version {template.revision}</Badge>
        <h3 className="text-lg font-extrabold text-foreground [overflow-wrap:anywhere]">{template.name}</h3>
        {template.notes?<p className="text-sm text-muted-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">{template.notes}</p>:null}
        {role==="trainer"&&template.author_id===userId?<Button asChild variant="secondary" className="mt-auto" size="sm"><Link href={workoutsHref(gymId,role,{view:"templates",page,edit:template.id})} prefetch={false}>Edit template<ArrowUpRight aria-hidden="true" /></Link></Button>:null}
      </Card></OperationReveal>
    </li>)}</ul>:<WorkoutNotice title="No templates on this page" description="Create a workout with exercises, target sets and rest intervals." />}
    <Pagination page={page} hasNext={result.rows.length>workoutPageSize} href={next=>workoutsHref(gymId,role,{view:"templates",page:next})} />
  </section>;
}

async function Schedule({membership,supabase,member,replace}:Context&{member:string;replace?:string}) {
  const {gymId,role}=membership;
  if (role!=="trainer") return null;
  const access=await readTrainerAssignments(supabase,gymId,{memberId:member,limit:1});
  if (access.kind!=="ready") return <WorkoutNotice title="Member scope unavailable" description="Reload to verify that this member is assigned to you." />;
  if (!access.rows[0]) return <WorkoutNotice title="Member unavailable" description="Choose an active member from your assigned member list." />;
  const [templates,replacement]=await Promise.all([readTemplates(supabase,gymId),replace?readWorkouts(supabase,gymId,{member,id:replace}):null]);
  if (templates.kind!=="ready") return <WorkoutReadFailure kind={templates.kind} />;
  const current=replacement?.kind==="ready"?replacement.rows[0]:undefined;
  if (replace&&(!current||current.completed_at||current.ended_at)) return <WorkoutNotice title="Workout unavailable to replace" description="Refresh the member’s current workouts and select an open assignment." />;
  if (!templates.rows.length) return <WorkoutNotice title="Build a template first" description="Use a training template to schedule a workout for this member." />;
  return <OperationReveal><Card className="space-y-4 rounded-2xl p-4 sm:p-6">
    <PanelHeading title={current?"Replace workout":"Schedule workout"} detail={`Assign a template to ${access.rows[0].full_name} (${access.rows[0].member_number}).`} icon={<CalendarDays aria-hidden="true" />} />
    <WorkoutForm action={workoutAction.bind(null,gymId,role,{kind:"schedule",member,replace:current?.id??null,request:randomUUID()})} label={current?"Replace assignment":"Assign workout"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <WorkoutField label="Workout template"><select name="template" className={workoutField} defaultValue="" required><option value="" disabled>Choose a template</option>
          {templates.rows.map(template=><option value={template.id+":"+template.revision} key={template.id}>{template.name} · v{template.revision}</option>)}
        </select></WorkoutField>
        <WorkoutField label="Scheduled date (gym local)"><input className={workoutField} type="date" name="date" defaultValue={current?.scheduled_on} required /></WorkoutField>
      </div>
      {current?<p className="text-sm text-muted-foreground">The previous assignment and any logged sets will stay in history.</p>:null}
    </WorkoutForm>
  </Card></OperationReveal>;
}

async function Assignments({membership,userId,supabase,page,member,replace}:Context&{page:number;member?:string;replace?:string}) {
  const {gymId,role}=membership;
  const result=await readWorkouts(supabase,gymId,{member:role==="member"?undefined:member,page});
  if (result.kind!=="ready") return <WorkoutReadFailure kind={result.kind} />;
  return <section className="space-y-4" aria-labelledby="workout-assignment-heading">
    <PanelHeading title={role==="member"?"Your workouts":"Workout assignments"} detail={role==="member"?"Open a scheduled workout or review your training history.":"Review current, ended, and completed workouts."}
      icon={<ClipboardList aria-hidden="true" />} id="workout-assignment-heading" />
    {member&&role==="trainer"?<Schedule membership={membership} userId={userId} supabase={supabase} member={member} replace={replace} />:null}
    {!member&&role==="trainer"?<p className="text-sm text-muted-foreground">To schedule a workout, open a member from your assigned members.</p>:null}
    {result.rows.length?<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{result.rows.slice(0,workoutPageSize).map((workout,index)=><li key={workout.id} className="min-w-0">
      {/* // MOTION: Reveal the first workout cards in order. The shared component suppresses movement when requested. */}
      <OperationReveal className="h-full" delay={Math.min(index,4)*0.04}><Card className="flex h-full min-w-0 flex-col gap-3 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><WorkoutStatus workout={workout} />
          <time dateTime={workout.scheduled_on} className="text-xs font-bold text-muted-foreground tabular-nums">{formatMembershipDate(workout.scheduled_on)}</time></div>
        <h3 className="text-lg font-extrabold text-foreground [overflow-wrap:anywhere]">{workout.title}</h3>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{workout.prescription.slice(0,3).map(item=>item.name).join(" · ")}{workout.prescription.length>3?" · +"+(workout.prescription.length-3):""}</p>
        <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3">
          <Button asChild variant="secondary" size="sm"><Link href={workoutHref(gymId,role,workout.id)} prefetch={false}>{role==="member"?"Open workout":"Review progress"}<ArrowUpRight aria-hidden="true" /></Link></Button>
          {role==="gym_admin"?<Button asChild variant="ghost" size="sm"><Link href={memberProfileHref(gymId,workout.member_id)} prefetch={false}>Member profile</Link></Button>:null}
        </div>
      </Card></OperationReveal>
    </li>)}</ul>:<WorkoutNotice title="No workouts on this page" description={role==="member"?"Scheduled workouts and completed sessions will appear here.":"New workouts and their history will appear after a Trainer assigns a template."} />}
    <Pagination page={page} hasNext={result.rows.length>workoutPageSize} href={next=>workoutsHref(gymId,role,{view:"assignments",member,page:next})} />
  </section>;
}

export function WorkoutWorkspace({membership,userId,supabase,query}:Context&{query:WorkoutQuery}) {
  const {gymId,gymName,role}=membership;
  const ctx={membership,userId,supabase};
  const view=role==="member"?"assignments":query.view==="assignments"||query.view==="templates"?query.view:"library";
  const page=pageNumber(query.page);
  const tabs=[{key:"library",label:"Exercise library"},{key:"templates",label:"Templates"},{key:"assignments",label:"Assignments"}];
  return <PortalShell gymId={gymId} backHref={gymPortalHref(gymId,role)} backLabel={role==="member"?"Member portal":role==="trainer"?"Trainer workspace":"Gym Admin"} operational>
    <OperationHeader gym={gymName} title="Workouts" emblem={<Dumbbell />} detail={role==="member"?"Follow your training plan, record sets, and review completed workouts.":"Build training sessions and review workout progress in this gym."} />
    {role!=="member"?<nav aria-label="Workout sections" className="mt-5 flex flex-wrap gap-2">{tabs.map(tab=><Button asChild variant={tab.key===view?"primary":"secondary"} key={tab.key}>
      <Link href={workoutsHref(gymId,role,{view:tab.key})} prefetch={false} aria-current={tab.key===view?"page":undefined}>{tab.label}</Link></Button>)}</nav>:null}
    <div className="mt-5 min-w-0">
      {view==="library"?<Library {...ctx} page={page} />:view==="templates"?<Templates {...ctx} page={page} edit={typeof query.edit==="string"?query.edit:undefined} />:
        <Assignments {...ctx} page={page} member={role==="member"?undefined:id(query.member)} replace={id(query.replace)} />}
    </div>
  </PortalShell>;
}
