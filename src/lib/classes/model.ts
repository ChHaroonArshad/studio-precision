import { z } from "zod";

import { gymPortalHref, type GymRole } from "@/config/portals";
import { isCalendarDate } from "@/lib/memberships/dates";

const uuid = z.uuid();
const instant = z.iso.datetime({ offset: true });
const text = z.string();
const positive = z.number().int().positive();
const count = z.number().int().nonnegative();
export const localClassTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/)
  .refine(value => isCalendarDate(value.slice(0,10)));
const integerInput = (min: number,max: number) => z.string().regex(/^\d{1,10}$/).transform(Number).pipe(z.number().int().min(min).max(max));

export const classTypeInput = z.strictObject({
  title: text.trim().min(1).max(100), description: text.trim().max(2000), minutes: integerInput(5,240),
  capacity: integerInput(1,100), trainer: uuid, active: z.enum(["active","inactive"]),
});
export const classSessionInput = z.strictObject({
  type: text.transform(value => value.split(":")).pipe(z.tuple([uuid,integerInput(1,2_147_483_647)])),
  start: localClassTime, weeks: integerInput(1,8), occurrence: z.enum(["","earlier","later"]).optional(),
});
const cancellationReason=z.enum(["member_request","member_archived","membership_revoked","member_unlinked"]);
export const cancellationLabels:Record<z.infer<typeof cancellationReason>,string>={
  member_request:"Cancelled by member", member_archived:"Member archived",
  membership_revoked:"Membership access removed", member_unlinked:"Member account unlinked",
};
export const classType = z.object({
  id:uuid,title:text,description:text,duration_minutes:positive,capacity:positive,trainer_id:uuid,active:z.boolean(),revision:positive,
});
export const classSession = z.object({
  id:uuid,type_id:uuid,title:text,description:text,instructor:text,timezone:text,starts_at:instant,ends_at:instant,capacity:positive,
  revision:positive,cancelled_at:instant.nullable(),status:z.enum(["Cancelled","In progress","Completed","Scheduled"]),
  instructor_available:z.boolean(),editable:z.boolean(),local_start:localClassTime,booked:count,
  own_booking:z.object({id:uuid,cancelled:z.boolean(),reason:cancellationReason.nullish()}).nullable(),eligible:z.boolean(),
});
export const classBoard=z.object({timezone:text.nullable(),linked:z.boolean(),types:z.array(classType),sessions:z.array(classSession)});
const calendarSession=z.object({
  id:uuid,title:text,instructor:text,starts_at:instant,ends_at:instant,cancelled_at:instant.nullable(),day:z.iso.date(),
});
export const classCalendar=z.union([
  z.object({timezone:z.null(),sessions:z.tuple([])}),
  z.object({timezone:text,anchor:z.iso.date(),first:z.iso.date(),until:z.iso.date(),invalid_trainer:z.boolean(),
    trainers:z.array(z.object({id:uuid,name:text})).max(201),sessions:z.array(calendarSession).max(501)}),
]);
export const calendarView=z.enum(["day","week","month"]);
const waitlistState = z.enum(["waiting", "offered", "accepted", "left", "expired", "ineligible", "class_changed"]);
export const waitlistSummary = z.object({
  mine: z.object({ id: uuid, state: waitlistState, deadline: instant.nullable(), position: positive.nullable() }).nullable(),
  waiting: count, held: count,
  roster: z.array(z.object({ id: uuid, state: waitlistState, joined_at: instant, deadline: instant.nullable(),
    full_name: text, member_number: text })),
});
export const waitlistBoard = z.record(uuid, waitlistSummary.nullable());
export type WaitlistSummary = z.infer<typeof waitlistSummary>;
export const classRoster=z.object({
  title:text,instructor:text,starts_at:instant,timezone:text,cancelled:z.boolean(),bookings:z.array(z.object({
    id:uuid,name:text,number:text,booked_at:instant,status:z.enum([
      "Cancelled by member","Member archived","Membership access removed","Member account unlinked","Class cancelled","Booked",
    ]),
  })),
});
export type ClassType=z.infer<typeof classType>;
export type ClassSession=z.infer<typeof classSession>;
export type ClassView="upcoming"|"history"|"mine";
export const classPageSize=12;
export const classInput="min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";

export function classesHref(gymId:string,role:GymRole,query:Record<string,string|number|undefined>={}) {
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(query)) if(value!==undefined) params.set(key,String(value));
  return gymPortalHref(gymId,role)+"/classes"+(params.size?"?"+params:"");
}

export function sessionDate(start:string,timezone:string) {
  return new Intl.DateTimeFormat("en",{weekday:"short",month:"short",day:"numeric",year:"numeric",timeZone:timezone}).format(new Date(start));
}

export function sessionTime(start:string,timezone:string) {
  return new Intl.DateTimeFormat("en",{hour:"numeric",minute:"2-digit",timeZone:timezone}).format(new Date(start));
}
