import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { CalendarClock } from "lucide-react";
import { AvailabilityForm } from "@/components/classes/availability-form";
import { ClassLoading } from "@/components/classes/workspace";
import { OperationHeader,PanelHeading } from "@/components/operations/page-header";
import { PortalShell } from "@/components/portal/portal-shell";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { classesHref,classInput,sessionDate,sessionTime } from "@/lib/classes/model";
import { readAssignableTrainers } from "@/lib/trainers/read";
import { trainerLabel } from "@/lib/trainers/routes";
import { saveAvailability } from "./actions";

export const metadata:Metadata={title:"Trainer availability",robots:{index:false}};
type Props={params:Promise<{gymId:string;portal:string}>;searchParams:Promise<{trainer?:string;history?:string}>};
const instant=z.iso.datetime({offset:true});
const windows=z.array(z.object({id:z.uuid(),starts_at:instant,ends_at:instant,timezone:z.string(),
  revision:z.number().int().positive(),cancelled_at:instant.nullable()})).max(51);

function localInput(instant:string,zone:string) {
  const parts=new Intl.DateTimeFormat("en",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(instant));
  const part=(field:string)=>parts.find(value=>value.type===field)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

async function Content({params,searchParams}:Props) {
  await connection();
  const {gymId,portal}=await params;
  const role=roleForPortal(portal);
  if (role!=="gym_admin" && role!=="trainer") notFound();
  const access=await requireGymRole(gymId,role);
  if (access.kind!=="authorized") return <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
  const gym=access.membership.gymId;
  const {trainer,history}=await searchParams;
  const schedule=classesHref(gym,role);
  const base=schedule+"/availability";
  const roster=role==="gym_admin" ? await readAssignableTrainers(access.supabase,gym) : null;
  const staff=roster?.kind==="ready" ? roster.rows : [];
  const selected=role==="trainer" ? access.userId : staff.find(row=>row.trainer_id===trainer)?.trainer_id??(!trainer?staff[0]?.trainer_id:undefined);
  const permalink=base+(role==="gym_admin" && selected ? "?trainer="+selected+(history==="1"?"&history=1":"") : history==="1"?"?history=1":"");
  const now=new Date();
  const result=selected ? await (() => {
    const query=access.supabase.from("trainer_availability").select("id,starts_at,ends_at,timezone,revision,cancelled_at")
      .eq("gym_id",gym).eq("trainer_id",selected);
    return (history==="1" ? query : query.is("cancelled_at",null).gt("ends_at",now.toISOString()))
      .order("starts_at",{ascending:history!=="1"}).limit(51);
  })() : null;
  const parsed=windows.safeParse(result?.data);
  return <PortalShell gymId={gym} operational backHref={schedule+"/calendar"} backLabel="Class calendar">
    <OperationHeader gym={access.membership.gymName} title="Trainer availability" emblem={<CalendarClock aria-hidden="true"/>}
      detail="Set dated windows in the gym timezone. On days with a window, new sessions must fit inside it." />
    <Card className="mt-5 space-y-4 rounded-2xl p-4 sm:p-6">
      <form action={base} className="flex flex-wrap items-end gap-3">
        {role==="gym_admin" && staff.length ? <label className="grid min-w-0 flex-1 gap-1.5 text-sm font-semibold">
          Trainer<select name="trainer" defaultValue={selected??""} className={classInput}>
            {staff.map(row=><option value={row.trainer_id} key={row.trainer_id}>{trainerLabel(row.trainer_name,row.trainer_id)}</option>)}
          </select>
        </label> : null}
        <label className="grid gap-1.5 text-sm font-semibold">View<select name="history" defaultValue={history==="1"?"1":""} className={classInput}>
          <option value="">Upcoming</option><option value="1">History and upcoming</option>
        </select></label>
        <Button type="submit" variant="secondary">Show availability</Button>
      </form>
      {selected && result && !result.error && parsed.success ? <>
        <PanelHeading title="Add a dated window" detail="Both times must be on the same gym-local date." icon={<CalendarClock aria-hidden="true"/>} />
        <AvailabilityForm key={selected} action={saveAvailability.bind(null,gym,role,selected,null,null)} permalink={permalink} />
      </> : <p role="status" className="text-sm text-muted-foreground">{selected?"Availability is currently unavailable.":"Choose an active trainer to manage availability."}</p>}
    </Card>
    {selected && parsed.success ? <section className="mt-5 space-y-3" aria-label="Availability windows">
      {parsed.data.length>50 ? <p role="status" className="text-sm text-muted-foreground">Showing the first 50 windows in this view.</p> : null}
      {parsed.data.slice(0,50).map(window=><Card className="space-y-3 rounded-2xl p-4 sm:p-5" key={window.id}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">{sessionDate(window.starts_at,window.timezone)} · {sessionTime(window.starts_at,window.timezone)}–{sessionTime(window.ends_at,window.timezone)} <span className="font-normal text-muted-foreground">{window.timezone}</span></p>
          <Badge variant={window.cancelled_at?"gold":"sage"}>{window.cancelled_at?"Cancelled":Date.parse(window.ends_at)<=now.getTime()?"Past":"Available"}</Badge>
        </div>
        {!window.cancelled_at && Date.parse(window.starts_at)>now.getTime() ? <details>
          <summary className="mb-3 cursor-pointer text-sm font-semibold text-sage-deep focus-visible:outline-2">Edit availability</summary>
          <AvailabilityForm action={saveAvailability.bind(null,gym,role,selected,window.id,window.revision)} permalink={permalink}
            initial={{start:localInput(window.starts_at,window.timezone),end:localInput(window.ends_at,window.timezone)}} />
        </details> : null}
      </Card>)}
      {!parsed.data.length ? <p role="status" className="text-sm text-muted-foreground">No availability windows in this view.</p> : null}
    </section> : null}
  </PortalShell>;
}

export default function Page(props:Props) {
  return <Suspense fallback={<ClassLoading />}><Content {...props}/></Suspense>;
}
