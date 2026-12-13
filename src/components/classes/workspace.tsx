import { randomUUID } from "node:crypto";
import { CalendarDays, Clock3, DoorOpen, ListChecks, UsersRound } from "lucide-react";
import Link from "next/link";

import { classAction } from "@/app/(portal)/gyms/[gymId]/[portal]/classes/actions";
import { OperationHeader,PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref,type GymRole } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { cancellationLabels,classInput,classesHref,classPageSize,sessionDate,sessionTime,type ClassSession,type ClassType,type ClassView,type WaitlistSummary } from "@/lib/classes/model";
import { readClassBoard,readClassRoster,readWaitlist } from "@/lib/classes/read";
import { readAssignableTrainers,type TrainerRosterRow } from "@/lib/trainers/read";

import { ClassField,ClassForm,ScheduleFields } from "./class-form";
import { WaitlistMember, WaitlistRoster } from "./waitlist-panel";

type Context={membership:GymMembership;supabase:AuthenticatedUser["supabase"]};
export type ClassQuery=Record<string,string|string[]|undefined>;
const pageNumber=(value:unknown)=>typeof value==="string"&&/^[1-9]\d{0,2}$/.test(value)?Math.min(101,Number(value)):1;

export function ClassLoading() {
  return <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-7" aria-busy="true">
    <p role="status" className="text-sm font-semibold text-muted-foreground">Loading class schedule…</p>
    <Skeleton className="h-32 w-full rounded-2xl motion-reduce:animate-none" />
    <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" /><Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" /></div>
  </main>;
}

function Notice({title,detail}:{title:string;detail:string}) {
  return <Card className="rounded-2xl p-4"><EmptyState title={title} description={detail} icon={<CalendarDays aria-hidden="true" className="size-5" />} /></Card>;
}

function Failure({kind}:{kind:"pending"|"unavailable"|"denied"}) {
  const title=kind==="pending"?"Class scheduling awaiting activation":kind==="denied"?"Class not available":"Schedule unavailable";
  return <Notice title={title} detail={kind==="pending"?"This environment is awaiting the class scheduling migration.":kind==="denied"?"Open a class from your authorized schedule.":"Reload the page to try again."} />;
}

function TypeForm({gymId,type,trainers}:{gymId:string;type?:ClassType;trainers:TrainerRosterRow[]}) {
  return <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
    <PanelHeading title={type?"Edit class type":"New class type"} icon={<ListChecks aria-hidden="true" />} />
    {!!trainers.length?<ClassForm action={classAction.bind(null,gymId,"gym_admin",{kind:"type",id:type?.id??null,revision:type?.revision??null})} label="Save class type">
      <ClassField label="Class title"><input name="title" className={classInput} required maxLength={100} defaultValue={type?.title} placeholder="Strength Foundations" /></ClassField>
      <ClassField label="Description"><textarea name="description" className={classInput} rows={3} maxLength={2000} defaultValue={type?.description} /></ClassField>
      <div className="grid grid-cols-2 gap-3">
        <ClassField label="Minutes"><input name="minutes" className={classInput} type="number" min={5} max={240} defaultValue={type?.duration_minutes??45} required /></ClassField>
        <ClassField label="Capacity"><input name="capacity" className={classInput} type="number" min={1} max={100} defaultValue={type?.capacity??12} required /></ClassField>
      </div>
      <ClassField label="Instructor"><select name="trainer" className={classInput} required defaultValue={trainers.some(row=>row.trainer_id===type?.trainer_id)?type?.trainer_id:""}>
        <option value="" disabled>Choose an active trainer</option>
        {trainers.map(t=><option value={t.trainer_id} key={t.trainer_id}>{t.trainer_name??"Studio instructor"}</option>)}
      </select></ClassField>
      <ClassField label="Catalogue status"><select name="active" className={classInput} defaultValue={type?.active===false?"inactive":"active"}><option value="active">Active</option><option value="inactive">Inactive</option></select></ClassField>
    </ClassForm>:<p className="text-sm text-muted-foreground">An active Trainer is required before you can save a class type.</p>}
  </Card>;
}

function ScheduleForm({gymId,types,timezone,session}:{gymId:string;types:ClassType[];timezone:string|null;session?:ClassSession}) {
  if (session && !session.editable && timezone) {
    return <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
      <PanelHeading title="Reschedule class" detail={session.title} icon={<CalendarDays aria-hidden="true" />} />
      <p className="text-sm text-muted-foreground">Confirmed bookings stay in place. Booked members receive a schedule update. The class details, instructor, duration, and capacity stay the same.</p>
      <ClassForm action={classAction.bind(null,gymId,"gym_admin",{kind:"reschedule",id:session.id,revision:session.revision})} label="Reschedule class">
        <ClassField label={`New local start · ${timezone}`}><input name="start" className={classInput} type="datetime-local"
          defaultValue={session.timezone===timezone?session.local_start:undefined} required /></ClassField>
        <ClassField label="If the local time repeats"><select name="occurrence" className={classInput}>
          <option value="">Ask me to choose</option><option value="earlier">Earlier occurrence</option><option value="later">Later occurrence</option>
        </select></ClassField>
      </ClassForm>
    </Card>;
  }
  const active=types.filter(type=>type.active);
  const selected=active.find(type=>type.id===session?.type_id);
  return <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
    <PanelHeading title={session?"Edit session":"Schedule class"} icon={<CalendarDays aria-hidden="true" />} />
    {timezone&&active.length?<ClassForm action={classAction.bind(null,gymId,"gym_admin",{kind:"session",id:session?.id??null,revision:session?.revision??null})}
      label={session?"Save session":"Publish schedule"}>
      <ScheduleFields types={active} timezone={timezone} selected={selected?selected.id+":"+selected.revision:""}
        localStart={session?.timezone===timezone?session.local_start:undefined} edit={Boolean(session)} />
      <p className="text-xs leading-relaxed text-muted-foreground">All sessions must fit inside gym hours. The selected class type supplies the instructor, duration, and capacity.</p>
    </ClassForm>:<p className="text-sm text-muted-foreground">{timezone?"Create an active class type first.":"Configure the gym timezone and opening hours first."}</p>}
  </Card>;
}

function ClassCard({session,gymId,role,linked,base,waitlist}:{session:ClassSession;gymId:string;role:GymRole;linked:boolean;base:string;waitlist?:WaitlistSummary|null}) {
  const occupied=session.booked+(waitlist?.held??0);
  const left=Math.max(0,session.capacity-occupied);
  const booked=session.own_booking&&!session.own_booking.cancelled?session.own_booking:null;
  const scheduled=session.status==="Scheduled";
  return <Card className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl">
    <div className="bg-[#293f35] px-4 py-4 text-white sm:px-5">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-bold text-[#f2deba]">
        <CalendarDays aria-hidden="true" className="size-4" /><time dateTime={session.starts_at}>{sessionDate(session.starts_at,session.timezone)}</time>
      </p>
      <h3 className="text-lg font-extrabold tracking-tight [overflow-wrap:anywhere]">{session.title}</h3>
    </div>
    <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap gap-2">
        <Badge className="rounded-full" variant={session.status==="Cancelled"?"gold":"sage"}>{session.status}</Badge>
        {scheduled&&!session.instructor_available?<Badge className="rounded-full" variant="gold">Instructor unavailable</Badge>:null}
        {booked&&session.status!=="Cancelled"?<Badge className="rounded-full" variant="gold">Your booking</Badge>:null}
        {role==="member"&&waitlist?.mine?.state==="expired"&&<Badge className="rounded-full" variant="neutral">Previous offer expired</Badge>}
        {session.own_booking?.cancelled?<Badge className="rounded-full" variant="neutral">
          {session.own_booking.reason?cancellationLabels[session.own_booking.reason]:"Booking cancelled"}
        </Badge>:null}
      </div>
      <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-foreground">
        <Clock3 aria-hidden="true" className="size-4" />{sessionTime(session.starts_at,session.timezone)}–{sessionTime(session.ends_at,session.timezone)}
        <span className="font-normal text-muted-foreground">{session.timezone}</span>
      </p>
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Instructor <strong className="text-foreground">{session.instructor}</strong></p>
      {session.description?<p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{session.description}</p>:null}
      <div className="mt-auto space-y-1">
        <p className="text-sm font-bold">{scheduled?left?`${left} ${left===1?"place":"places"} available`:"Class full":session.booked+" bookings"} <span className="text-xs font-normal text-muted-foreground">· {session.capacity} capacity</span></p>
        <div className="h-1.5 overflow-hidden rounded-full bg-sage-soft" aria-hidden="true"><div className="h-full rounded-full bg-sage-deep" style={{width:`${Math.min(100,occupied/session.capacity*100)}%`}} /></div>
        {role!=="member"&&waitlist?<p className="text-xs text-muted-foreground">{waitlist.waiting} waiting · {waitlist.held} offers holding seats</p>:null}
      </div>
      {role==="member"&&scheduled?<div className="border-t border-border pt-3">
        {booked?<ClassForm key="cancel" action={classAction.bind(null,gymId,role,{kind:"release",id:session.id,revision:session.revision,booking:booked.id})} label="Cancel my booking" />:
          !session.instructor_available?<p className="text-sm text-muted-foreground">Booking paused while the instructor is unavailable.</p>:
          !linked||!session.eligible?<p className="text-sm text-muted-foreground">An active member record and a membership covering this date are required.</p>:
          waitlist&&(!left||waitlist.mine?.state==="waiting"||waitlist.mine?.state==="offered")
            ? <WaitlistMember gym={gymId} session={session} row={waitlist} full={!left} />
            : left?<ClassForm key="book" action={classAction.bind(null,gymId,role,{kind:"book",id:session.id,revision:session.revision,request:randomUUID()})} label="Book a place" />:null}
      </div>:null}
      {role!=="member"?<div className="space-y-2 border-t border-border pt-3">
        <div className="flex flex-wrap gap-2"><Button asChild variant="secondary" size="sm"><Link prefetch={false} href={classesHref(gymId,role)+"/"+session.id}>View roster</Link></Button>
          {role==="gym_admin"&&scheduled?<Button asChild variant="ghost" size="sm"><Link prefetch={false} href={base+(base.includes("?")?"&":"?")+"session="+session.id}>{session.editable?"Edit session":"Reschedule"}</Link></Button>:null}
        </div>
        {role==="gym_admin"&&scheduled?<details className="rounded-lg border border-border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold">Cancel session</summary>
          <p className="my-2 text-muted-foreground">This closes the session to bookings and preserves its roster history.</p>
          <ClassForm action={classAction.bind(null,gymId,role,{kind:"cancel_session",id:session.id,revision:session.revision})} label="Confirm cancellation" />
        </details>:null}
      </div>:null}
    </div>
  </Card>;
}

export async function ClassWorkspace({membership,supabase,query}:{query:ClassQuery}&Context) {
  const {gymId,gymName,role}=membership;
  const view:ClassView=role==="member"?(query.view==="mine"?"mine":"upcoming"):(query.view==="history"?"history":"upcoming");
  const page=pageNumber(query.page);
  const result=await readClassBoard(supabase,gymId,view,page);
  const queue=result.kind==="ready"&&result.data.sessions.length
    ? await readWaitlist(supabase,gymId,result.data.sessions.map(session=>session.id)) : null;
  const base=classesHref(gymId,role,{view:view==="upcoming"?undefined:view,page:page===1?undefined:page});
  const tabs=role==="member"?[["upcoming","Browse classes"],["mine","My bookings and waitlist"]]:[["upcoming","Upcoming"],["history","Session history"]];
  return <PortalShell gymId={gymId} backHref={gymPortalHref(gymId,role)} backLabel="Back to workspace" operational>
    <OperationHeader gym={gymName} title={role==="member"?"Classes & bookings":"Class schedule"} emblem={<CalendarDays />}
      detail={role==="gym_admin"?"Publish classes, manage bookings, and review rosters.":role==="trainer"?"Review your upcoming classes and the members booked to attend.":"Find your next session and manage your reservations."} />
    <div className="mt-5 space-y-5">
      {result.kind!=="ready"?<Failure kind={result.kind} />:<>
        <nav aria-label="Schedule views" className="flex flex-wrap gap-2">
          {tabs.map(([key,label])=><Button key={key} asChild variant={key===view?"primary":"secondary"}>
            <Link aria-current={key===view?"page":undefined} href={classesHref(gymId,role,{view:key==="upcoming"?undefined:key})} prefetch={false}>{label}</Link>
          </Button>)}
          {role==="gym_admin"?<Button asChild variant="secondary"><Link href={base+(base.includes("?")?"&":"?")+"type=new"} prefetch={false}>New class type</Link></Button>:null}
          {role!=="member"?<Button asChild variant="secondary"><Link href={classesHref(gymId,role)+"/calendar"} prefetch={false}>Calendar</Link></Button>:null}
        </nav>
        {role==="gym_admin"?<AdminTools membership={membership} supabase={supabase} types={result.data.types} sessions={result.data.sessions}
          timezone={result.data.timezone} query={query} base={base} />:null}
        <section aria-labelledby="class-list">
          <PanelHeading id="class-list" title={view==="mine"?"Your bookings and waitlist":view==="history"?"Past and cancelled sessions":"Upcoming classes"}
            icon={<DoorOpen aria-hidden="true" />} />
          {result.data.sessions.length?<ul className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{result.data.sessions.slice(0,classPageSize).map((session,index)=><li className="min-w-0" key={session.id}>
            {/* // MOTION: Stagger the first session cards using the shared reduced-motion-aware reveal. */}
            <OperationReveal className="h-full" delay={Math.min(index,4)*0.04}><ClassCard session={session} gymId={gymId} role={role} linked={result.data.linked}
              base={base} waitlist={queue?.kind==="ready"?queue.data[session.id]:undefined} /></OperationReveal>
          </li>)}</ul>:<div className="mt-3"><Notice title={view==="mine"?"No bookings to show":"No sessions on this page"} detail={view==="mine"?"Reserve a place in an eligible class to build your booking history.":"Sessions will appear here when they match this view."} /></div>}
          {page>1||result.data.sessions.length>classPageSize?<nav aria-label="Class pages" className="mt-4 flex flex-wrap items-center gap-3">
            {page>1?<Button asChild variant="secondary"><Link href={classesHref(gymId,role,{view,page:page-1})} prefetch={false}>Previous</Link></Button>:null}
            <span className="text-sm font-semibold text-muted-foreground">Page {page}</span>
            {page<101&&result.data.sessions.length>classPageSize?<Button asChild variant="secondary"><Link href={classesHref(gymId,role,{view,page:page+1})} prefetch={false}>Next</Link></Button>:null}
          </nav>:null}
        </section>
      </>}
    </div>
  </PortalShell>;
}

async function AdminTools({membership,supabase,types,sessions,timezone,query,base}:Context&{
  types:ClassType[];sessions:ClassSession[];timezone:string|null;query:ClassQuery;base:string;
}) {
  const {gymId}=membership;
  const edited=types.find(type=>type.id===query.type);
  const showForm=query.type==="new"||edited;
  const editedSession=sessions.find(s=>s.id===query.session&&s.status==="Scheduled");
  const trainers=showForm?await readAssignableTrainers(supabase,gymId):null;
  return <section className="grid min-w-0 items-start gap-4 lg:grid-cols-2" aria-label="Class management">
    <div className="space-y-4">
      {trainers?.kind==="ready"?<TypeForm key={edited?.revision??"new"} gymId={gymId} type={edited} trainers={trainers.rows} />:
        trainers?<Failure kind={trainers.kind} />:null}
      <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
        <PanelHeading title="Class types" detail="Manage the defaults used when publishing sessions." icon={<ListChecks aria-hidden="true" />} />
        {types.length?<ul className="divide-y divide-border">{types.map(type=><li key={type.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="min-w-0"><p className="font-bold [overflow-wrap:anywhere]">{type.title}</p>
            <p className="text-xs text-muted-foreground">{type.duration_minutes} min · {type.capacity} places · {type.active?"Active":"Inactive"}</p></div>
          <Button variant="ghost" size="sm" asChild><Link prefetch={false} href={base+(base.includes("?")?"&":"?")+"type="+type.id}>Edit class type</Link></Button>
        </li>)}</ul>:<p className="text-sm text-muted-foreground">Create a class type to start scheduling.</p>}
      </Card>
    </div>
    <ScheduleForm key={editedSession ? editedSession.id + (editedSession.editable ? `:${editedSession.revision}` : ":reschedule") : "new"}
      gymId={gymId} types={types} timezone={timezone} session={editedSession} />
  </section>;
}

export async function ClassRosterPage({membership,supabase,sessionId}:Context&{sessionId:string}) {
  const {gymId,gymName,role}=membership;
  const [roster,queue]=await Promise.all([
    readClassRoster(supabase,gymId,sessionId), readWaitlist(supabase,gymId,[sessionId],role==="gym_admin"),
  ]);
  const waitlist=queue.kind==="ready"?queue.data[sessionId]:null;
  return <PortalShell gymId={gymId} backHref={classesHref(gymId,role)} backLabel="Back to class schedule" operational>
    <OperationHeader compact gym={gymName} title={roster.kind==="ready"?roster.data.title:"Class roster"} emblem={<UsersRound />}
      detail={roster.kind==="ready"?sessionDate(roster.data.starts_at,roster.data.timezone)+" · "+roster.data.instructor:"Booking history for your authorized session."} />
    <div className="mt-5 grid gap-4">
      {roster.kind!=="ready"?<Failure kind={roster.kind} />:roster.data.bookings.length?<Card className="space-y-3 rounded-2xl p-4 sm:p-5">
        <PanelHeading title="Booking history" icon={<UsersRound aria-hidden="true" />} />
        <ul className="divide-y divide-border">{roster.data.bookings.map(entry=><li key={entry.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0"><p className="font-bold [overflow-wrap:anywhere]">{entry.name}</p>
            <p className="text-xs text-muted-foreground">{entry.number} · <time dateTime={entry.booked_at}>{sessionDate(entry.booked_at,roster.data.timezone)}</time></p></div>
          <Badge className="rounded-full" variant={entry.status==="Booked"?"sage":"gold"}>{entry.status}</Badge>
        </li>)}</ul>
      </Card>:<Notice title="No bookings yet" detail="Bookings and cancellations for this session will appear here." />}
      {roster.kind==="ready"&&waitlist&&<WaitlistRoster row={waitlist} admin={role==="gym_admin"} timezone={roster.data.timezone} />}
    </div>
  </PortalShell>;
}
