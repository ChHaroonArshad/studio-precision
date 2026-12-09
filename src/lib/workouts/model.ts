import { z } from "zod";

import { gymPortalHref, type GymRole } from "@/config/portals";
import { calendarDateInZone, isCalendarDate } from "@/lib/memberships/dates";

export const workoutPageSize = 12;
export const studioImage = "/images/studio-floor.webp";
const uuid = z.uuid();
const integer = (min: number, max: number) => z.number().int().min(min).max(max);
export const weightInput = z.string().regex(/^(?:\d{1,4}(?:\.\d{1,2})?)?$/).transform(value => value || null);
export const formInteger = (min: number, max: number) => z.string().regex(/^\d{1,4}$/).transform(Number).pipe(integer(min,max));
const kind = z.enum(["reps","timed"]);
const image = z.literal("studio-floor").nullable();
const video = z.string().regex(/^[\w-]{11}$/).nullable();
const weight = z.union([z.number(),z.string()]).transform(String).nullable();
const date = z.string().refine(isCalendarDate);
const stamp = z.iso.datetime({ offset:true });

export function youtubeId(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return null;
    const id = url.hostname === "youtu.be" ? /^\/([\w-]{11})$/.exec(url.pathname)?.[1]
      : ["youtube.com", "www.youtube.com"].includes(url.hostname) && url.pathname === "/watch"
        && url.searchParams.getAll("v").length === 1 ? url.searchParams.get("v") : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const exerciseFields = z.object({ name:z.string().min(1), instructions:z.string().min(1), muscle_group:z.string().min(1),
  equipment:z.string().min(1), kind, image_ref:image, video_id:video });
export const exerciseRow = exerciseFields.extend({ id:uuid });
const planningFields={training_goal:z.string().nullable().optional(),plan_weeks:integer(1,104).nullable().optional(),
  schedule_notes:z.string().nullable().optional()};
export const templateRow = z.object({ id:uuid, author_id:uuid, name:z.string().min(1), notes:z.string(), revision:integer(1,2_147_483_647),
  ...planningFields });
const prescription = z.object({ position:integer(1,20),sets:integer(1,20),target:integer(1,3600),weight_kg:weight,
  rest_seconds:integer(0,3600),notes:z.string() });
export const templateItemRow = prescription.extend({ exercise_id:uuid });
const capturedMedia = z.object({
  id: uuid, kind: z.enum(["photo", "thumbnail", "clip"]), description: z.string().min(1).max(500),
});
export const workoutRow = z.object({ id:uuid, member_id:uuid, scheduled_on:date, timezone:z.string().min(1),
  title:z.string().min(1), notes:z.string(), prescription:z.array(exerciseFields.extend({
    ...prescription.shape, media: z.array(capturedMedia).max(3).optional(),
  })).min(1).max(20),
  ended_at:stamp.nullable(), completed_at:stamp.nullable(),ends_on:date.nullable().optional(),...planningFields });
export const setRow = z.object({ position:integer(1,20),set_number:integer(1,20),performed:integer(1,3600),weight_kg:weight });

export type Exercise = z.infer<typeof exerciseRow>;
export type Template = z.infer<typeof templateRow>;
export type TemplateItem = z.infer<typeof templateItemRow>;
export type Workout = z.infer<typeof workoutRow>;
export type WorkoutSet = z.infer<typeof setRow>;
export type PrescribedExercise = Workout["prescription"][number];

export const exerciseInput = z.strictObject({ name:z.string().trim().min(1).max(100), instructions:z.string().trim().min(1).max(3000),
  muscle:z.string().trim().min(1).max(80), equipment:z.string().trim().min(1).max(100), kind,
  image:z.enum(["","studio-floor"]).transform(value=>value||null),
  video:z.string().trim().max(500).refine(value=>!value||youtubeId(value)!==null).transform(value=>youtubeId(value)) });
export const templateItemInput = z.strictObject({ exercise_id:uuid,sets:formInteger(1,20),target:formInteger(1,3600),
  weight_kg:weightInput,rest_seconds:formInteger(0,3600),notes:z.string().trim().max(1000) });
export const templateInput = z.strictObject({ name:z.string().trim().min(1).max(100),notes:z.string().trim().max(2000),
  goal:z.string().trim().max(300).optional(),
  weeks:z.union([z.literal("").transform(()=>0),formInteger(1,104)]).optional(),
  schedule:z.string().trim().max(300).optional(),
  items:z.string().max(50_000).transform((value,context)=>{
    try { return JSON.parse(value) as unknown; }
    catch {context.addIssue({code:"custom",message:"Invalid prescription"});return z.NEVER;}
  }).pipe(z.array(templateItemInput).min(1).max(20)) });
const revisionInput=z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(integer(1,2_147_483_647));
export const scheduleInput = z.strictObject({
  template:z.string().transform(value=>value.split(":")).pipe(z.tuple([uuid,revisionInput])),date,through:date.optional(),
}).refine(value=>!value.through||value.through>=value.date);
export const workoutBatchMembers=z.array(uuid.transform(value=>value.toLowerCase())).min(1).max(20)
  .refine(values=>new Set(values).size===values.length);
export const logInput = z.strictObject({ performed:formInteger(1,3600),weight:weightInput });

export function workoutsHref(gymId: string, role: GymRole, options: { view?:string; page?:number; member?:string; replace?:string; edit?:string; q?:string } = {}) {
  const base = gymPortalHref(gymId,role)+"/workouts";
  const query = new URLSearchParams();
  if (options.view) query.set("view",options.view);
  if (options.page && options.page>1) query.set("page",String(options.page));
  if (options.member) query.set("member",options.member);
  if (options.replace) query.set("replace",options.replace);
  if (options.edit) query.set("edit",options.edit);
  if (options.q) query.set("q",options.q);
  return query.size ? base+"?"+query : base;
}

export function workoutHref(gymId:string,role:GymRole,id:string) {
  return workoutsHref(gymId,role)+"/"+id;
}

export function workoutStatus(workout:Workout) {
  if (workout.completed_at) return "Completed";
  if (workout.ended_at) return "Ended";
  return workout.scheduled_on>calendarDateInZone(workout.timezone)?"Upcoming":"Ready to train";
}
