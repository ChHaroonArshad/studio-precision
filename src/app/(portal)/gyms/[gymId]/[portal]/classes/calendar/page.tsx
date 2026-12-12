import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { ClassLoading,type ClassQuery } from "@/components/classes/workspace";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { calendarView,classesHref,classInput,sessionTime } from "@/lib/classes/model";
import { readStaffClassCalendar } from "@/lib/classes/read";
import { calendarDateInZone,formatMembershipDate,isCalendarDate } from "@/lib/memberships/dates";

export const metadata:Metadata={title:"Class calendar",robots:{index:false}};
type Props={params:Promise<{gymId:string;portal:string}>;searchParams:Promise<ClassQuery>};

function dayOffset(date:string,days:number) {
  const value=new Date(date+"T00:00:00.000Z");
  value.setUTCDate(value.getUTCDate()+days);
  return value.toISOString().slice(0,10);
}

async function Content({params,searchParams}:Props) {
  await connection();
  const {gymId,portal}=await params;
  const role=roleForPortal(portal);
  if(role!=="gym_admin"&&role!=="trainer") notFound();
  const access=await requireGymRole(gymId,role);
  if(access.kind!=="authorized") return <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
  const query=await searchParams;
  const parsedView=calendarView.safeParse(query.view??"week");
  const parsedTrainer=z.uuid().nullish().safeParse(query.trainer===""?null:query.trainer);
  const anchor=typeof query.date==="string"&&isCalendarDate(query.date)&&query.date>="0002-01-01"&&query.date<="9998-12-31"?query.date:null;
  const invalid=!parsedView.success||!parsedTrainer.success||(!anchor&&query.date!==undefined&&query.date!=="")
    ||(role==="trainer"&&Boolean(parsedTrainer.data));
  const view=parsedView.data??"week";
  const trainer=parsedTrainer.data??null;
  const schedule=classesHref(gymId,role);
  const base=schedule+"/calendar";
  const result=invalid?null:await readStaffClassCalendar(access.supabase,gymId,view,anchor,trainer);
  const data=result?.kind==="ready"&&result.data.timezone!==null?result.data:null;
  const entries=data?.sessions.slice(0,500)??[];
  const now=new Date();
  const today=data ? calendarDateInZone(data.timezone,now) : undefined;
  const href=(date:string)=>base+"?"+new URLSearchParams({view,date,...(trainer?{trainer}:{})});
  return <PortalShell gymId={gymId} backHref={schedule} backLabel="Back to class schedule" operational>
    <OperationHeader gym={access.membership.gymName} title="Class calendar" emblem={<CalendarDays />}
      detail={role==="trainer"?"Review the sessions you’re scheduled to teach.":"Review scheduled and cancelled sessions by date and instructor."}
      actions={<Button asChild variant="secondary"><Link href={schedule+"/availability"} prefetch={false}>Trainer availability</Link></Button>} />
    <Card className="mt-5 space-y-4 p-4 sm:p-5">
      <form action={base} className="flex flex-wrap items-end gap-3">
        <label className="w-full flex-1 basis-36 space-y-1 text-sm font-semibold">View
          <select name="view" className={classInput} defaultValue={view}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select>
        </label>
        <label className="w-full flex-1 basis-40 space-y-1 text-sm font-semibold">Date
          <input name="date" type="date" className={classInput} defaultValue={data?.anchor??anchor??""} min="0002-01-01" max="9998-12-31" />
        </label>
        {role==="gym_admin"&&data?<label className="w-full flex-1 basis-40 space-y-1 text-sm font-semibold">Instructor
          <select name="trainer" className={classInput} defaultValue={data.invalid_trainer?"":trainer??""}><option value="">All instructors</option>
            {data.trainers.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>:null}
        <Button type="submit" className="min-h-11">Show sessions</Button>
        <Button asChild variant="ghost"><Link href={base} prefetch={false}>Clear filters</Link></Button>
      </form>
      {invalid||data?.invalid_trainer?<p role="alert" className="text-sm font-semibold">Choose a valid date, view, and instructor for this gym.</p>:
        result?.kind!=="ready"?<p role="status" className="text-sm">{result?.kind==="pending"?"The calendar is awaiting database activation.":"The calendar could not be loaded. Try again from the class schedule."}</p>:
          !data?<p role="status" className="text-sm">Set the gym timezone to use the calendar.</p>:null}
    </Card>
    {data&&!data.invalid_trainer?<section className="mt-5 space-y-3" aria-labelledby="calendar-period">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="calendar-period" className="text-lg font-extrabold">{formatMembershipDate(data.first)}{view==="day"?"":" – "+formatMembershipDate(dayOffset(data.until,-1))}</h2>
          <p className="text-sm text-muted-foreground">{data.timezone}</p>
        </div>
        <nav className="flex flex-wrap gap-2" aria-label="Calendar periods">
          {data.first>"0002-01-01"?<Button asChild variant="secondary"><Link prefetch={false} href={href(dayOffset(data.first,-1))}>Previous {view}</Link></Button>:null}
          {today?<Button asChild variant="secondary"><Link prefetch={false} href={href(today)}>Today</Link></Button>:null}
          {data.until<="9998-12-31"?<Button asChild variant="secondary"><Link prefetch={false} href={href(data.until)}>Next {view}</Link></Button>:null}
        </nav>
      </div>
      {data.sessions.length>500?<p role="status" className="text-sm">Showing the first 500 sessions. Choose a shorter range or filter by instructor.</p>:null}
      {entries.length?<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {entries.map(session=><li className="min-w-0" key={session.id}>
          <Link prefetch={false} href={schedule+"/"+session.id}
            className="block h-full space-y-2 rounded-2xl border border-border bg-surface-raised p-4 transition-colors hover:border-sage-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep motion-reduce:transition-none">
            <p className="text-xs font-semibold text-muted-foreground">{formatMembershipDate(session.day)}</p>
            <p className="font-bold [overflow-wrap:anywhere]">{session.title}</p>
            <p className="text-sm tabular-nums">{sessionTime(session.starts_at,data.timezone)} – {sessionTime(session.ends_at,data.timezone)}</p>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{session.instructor}</p>
            {session.cancelled_at?<Badge variant="gold">Cancelled</Badge> :
              Date.parse(session.ends_at)<=now.getTime()?<Badge variant="neutral">Completed</Badge> :
                Date.parse(session.starts_at)<=now.getTime()?<Badge variant="sage">In progress</Badge> : <Badge variant="sage">Scheduled</Badge>}
          </Link>
        </li>)}
      </ul>:<Card className="p-5"><p>No class sessions in this period.</p></Card>}
    </section>:null}
  </PortalShell>;
}

export default function Page(props:Props) {
  return <Suspense fallback={<ClassLoading />}><Content {...props} /></Suspense>;
}
