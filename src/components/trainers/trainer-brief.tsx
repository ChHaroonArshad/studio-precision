import { CalendarDays, Dumbbell } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { classesHref, sessionDate, sessionTime } from "@/lib/classes/model";
import { readClassBoard, readStaffClassCalendar } from "@/lib/classes/read";
import { calendarDateInZone } from "@/lib/memberships/dates";
import { workoutsHref } from "@/lib/workouts/model";
import { readRecentTrainerTemplates } from "@/lib/workouts/read";

const linkStyle = "inline-flex min-h-10 items-center rounded-sm text-sm font-bold underline underline-offset-4 focus-visible:outline-2";

export async function TrainerBrief({supabase,gymId,userId}: {
  supabase:AuthenticatedUser["supabase"]; gymId:string; userId:string;
}) {
  const [schedule,day,templates] = await Promise.all([
    readClassBoard(supabase,gymId,"upcoming",1),
    readStaffClassCalendar(supabase,gymId,"day",null,null),
    readRecentTrainerTemplates(supabase,gymId,userId),
  ]);
  const board = schedule.kind === "ready" ? schedule.data : null;
  const zone = board?.timezone;
  const today = zone ? calendarDateInZone(zone) : null;
  const todaySessions = day.kind === "ready" ? day.data.sessions.filter(row=>!row.cancelled_at) : null;
  const upcoming = zone && today && board ? board.sessions
    .filter(row=>row.status==="Scheduled" && calendarDateInZone(zone,new Date(row.starts_at))>today) : [];
  const sections = [
    { label:"Today", rows:todaySessions, empty:"No sessions today." },
    { label:"Upcoming", rows:upcoming, empty:board?.sessions.length===13 ? "See the full schedule for later sessions." : "No later sessions scheduled." },
  ];

  return <OperationReveal className="mt-5 grid gap-4 lg:grid-cols-2" delay={0.05}>
    <section aria-labelledby="trainer-sessions-title">
      <Card className="h-full space-y-2 p-4 sm:p-5">
        <PanelHeading id="trainer-sessions-title" title="Your coaching schedule" icon={<CalendarDays aria-hidden="true" />} />
        {!board ? <p role="status" className="text-sm text-muted-foreground">Schedule could not be loaded.</p> :
          !today || !zone ? <p className="text-sm text-muted-foreground">Today’s schedule needs a timezone in Gym Settings.</p> :
          sections.map(({label,rows,empty})=><div key={label} className="space-y-1 border-b border-border pb-2">
              <h3 className="text-sm font-bold">{label}</h3>
              {!rows ? <p role="status" className="text-sm text-muted-foreground">Today’s sessions could not be loaded.</p> :
                rows.length ? <ul className="space-y-1 text-sm">
                {rows.slice(0,3).map(row=><li key={row.id} className="flex flex-wrap justify-between gap-x-2 [overflow-wrap:anywhere]">
                  <span>{row.title}</span>
                  <time className="text-muted-foreground" dateTime={row.starts_at}>{sessionDate(row.starts_at,zone)} · {sessionTime(row.starts_at,zone)}</time>
                </li>)}
              </ul> : <p className="text-sm text-muted-foreground">{empty}</p>}
            </div>)}
        <Link href={classesHref(gymId,"trainer")} prefetch={false} className={linkStyle}>Open class schedule</Link>
      </Card>
    </section>
    <section aria-labelledby="trainer-plans-title">
      <Card className="h-full space-y-2 p-4 sm:p-5">
        <PanelHeading id="trainer-plans-title" title="Recently updated workout plans" icon={<Dumbbell aria-hidden="true" />} />
        {templates.kind !== "ready" ? <p role="status" className="text-sm text-muted-foreground">Recent templates could not be loaded.</p> :
          templates.rows.length ? <ul className="divide-y divide-border">
            {templates.rows.map(row=><li key={row.id} className="text-sm [overflow-wrap:anywhere]">
              <Link className={linkStyle} prefetch={false} href={workoutsHref(gymId,"trainer",{view:"templates",edit:row.id})}>{row.name}</Link>
              {zone ? <span className="ml-2 text-muted-foreground"><time dateTime={row.updated_at}>{sessionDate(row.updated_at,zone)}</time></span> : null}
            </li>)}
          </ul> : <p className="text-sm text-muted-foreground">Your template updates will appear here.</p>}
        <Link href={workoutsHref(gymId,"trainer",{view:"templates",edit:"new"})} prefetch={false} className={linkStyle}>Create workout template</Link>
      </Card>
    </section>
  </OperationReveal>;
}
