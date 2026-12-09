"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { isGymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { exerciseInput, logInput, scheduleInput, templateInput, workoutBatchMembers, workoutHref, workoutsHref } from "@/lib/workouts/model";

const commandSchema = z.discriminatedUnion("kind", [
  z.strictObject({kind:z.literal("exercise")}),
  z.strictObject({kind:z.literal("template"),id:z.uuid().nullable(),revision:z.number().int().positive().nullable()}),
  z.strictObject({kind:z.literal("schedule"),member:z.uuid(),replace:z.uuid().nullable(),request:z.uuid()}),
  z.strictObject({kind:z.literal("schedule_batch"),request:z.uuid()}),
  z.strictObject({kind:z.literal("end"),id:z.uuid()}),
  z.strictObject({kind:z.literal("record"),id:z.uuid(),position:z.number().int().min(1).max(20),set:z.number().int().min(1).max(20)}),
  z.strictObject({kind:z.literal("complete"),id:z.uuid()}),
]);

export type WorkoutCommand = z.infer<typeof commandSchema>;
export type WorkoutFormState = {status:"idle"} | {status:"success"|"error";message:string};
const errorState = (message:string) => ({status:"error",message}) as const;
const invalid = errorState("Check the required fields and enter values within the displayed limits.");
const denied = errorState("Your current gym role or member assignment does not allow this action.");
const uncertain = errorState("The change could not be confirmed. Reload the page before trying again.");
const messages:Record<string,WorkoutFormState> = {
  saved:{status:"success",message:"Saved to your gym’s library."},
  scheduled:{status:"success",message:"Workout assigned."},
  ended:{status:"success",message:"Workout ended. Its history is preserved."},
  logged:{status:"success",message:"Set recorded."},
  completed:{status:"success",message:"Workout complete. Your training is saved in history."},
  unchanged:{status:"success",message:"This entry is already saved."},
  conflict:errorState("The record changed or this date already has an open workout. Refresh and review before saving."),
  stale_template:errorState("The template changed. Reload and choose the latest version."),
  timezone_required:errorState("Set the gym timezone before scheduling a workout."),
  invalid_date:errorState("Choose today or a future start date in the gym’s timezone and an end date on or after it."),
  closed:errorState("This workout is closed to new set entries."),
  upcoming:errorState("Logging opens on the scheduled day in the gym’s timezone."),
  invalid_set:errorState("Enter a valid result for this prescribed set."),
  sets_remaining:errorState("Record every prescribed set before completing the workout."),
};

export async function workoutAction(gymId:string,role:string,requested:WorkoutCommand,_previous:WorkoutFormState,form:FormData):Promise<WorkoutFormState> {
  if (typeof gymId!=="string" || !isGymRole(role)) return denied;
  const command=commandSchema.safeParse(requested);
  if (!command.success || !(form instanceof FormData)) return invalid;
  const intent=command.data;
  const allowed=intent.kind==="record"||intent.kind==="complete" ? role==="member" :
    intent.kind==="exercise"||intent.kind==="end" ? role==="trainer"||role==="gym_admin" : role==="trainer";
  if (!allowed) return denied;
  const access=await requireGymRole(gymId,role);
  if (access.kind!=="authorized") return denied;
  const entries=[...form.entries()].filter(([key])=>!key.startsWith("$ACTION_")&&!(intent.kind==="schedule_batch"&&key==="members"));
  if (entries.length!==new Set(entries.map(([key])=>key)).size) return invalid;
  const fields=Object.fromEntries(entries);
  const gym=access.membership.gymId;
  let rpc:string;
  let args:Record<string,unknown>={p_gym:gym};

  switch (intent.kind) {
    case "exercise": {
      const value=exerciseInput.safeParse(fields);
      if (!value.success) return errorState("Enter an exercise name, muscle group, equipment and form cues. Use an HTTPS YouTube watch or share link for a demo.");
      const input=value.data;
      rpc="save_exercise";
      args={...args,p_name:input.name,p_instructions:input.instructions,p_muscle:input.muscle,p_equipment:input.equipment,
        p_kind:input.kind,p_image:input.image,p_video:input.video};
      break;
    }
    case "template": {
      const value=templateInput.safeParse(fields);
      if (!value.success) return errorState("Name the template and complete each exercise prescription. Weight is optional and allows up to two decimal places.");
      rpc="save_workout_template";
      args={...args,p_template:intent.id,p_revision:intent.revision,p_name:value.data.name,p_notes:value.data.notes,p_items:value.data.items};
      if(value.data.goal!==undefined||value.data.weeks!==undefined||value.data.schedule!==undefined) {
        rpc="save_workout_template_metadata";
        args={...args,p_goal:value.data.goal??null,p_weeks:value.data.weeks??null,p_schedule:value.data.schedule??null};
      }
      break;
    }
    case "schedule": {
      const value=scheduleInput.safeParse(fields);
      if (!value.success) return errorState("Choose a workout template and a valid date range.");
      rpc=value.data.through?"schedule_workout_batch":"schedule_workout";
      args={...args,...(value.data.through?{p_members:[intent.member],p_through:value.data.through}:{p_member:intent.member}),
        p_template:value.data.template[0],p_revision:value.data.template[1],p_date:value.data.date,
        p_replaces:intent.replace,p_request:intent.request};
      break;
    }
    case "schedule_batch": {
      const value=scheduleInput.safeParse(fields);
      const members=workoutBatchMembers.safeParse(form.getAll("members"));
      if (!value.success||!value.data.through||!members.success) return errorState("Choose 1 to 20 assigned members, a template and a valid date range.");
      rpc="schedule_workout_batch";
      args={...args,p_members:members.data,p_template:value.data.template[0],p_revision:value.data.template[1],
        p_date:value.data.date,p_through:value.data.through,p_replaces:null,p_request:intent.request};
      break;
    }
    case "end": {
      if (entries.length) return invalid;
      rpc="end_workout";
      args={...args,p_workout:intent.id};
      break;
    }
    case "record":
    case "complete": {
      const value=logInput.safeParse(fields);
      if (intent.kind==="record"&&!value.success || intent.kind==="complete"&&entries.length) return invalid;
      rpc="log_workout";
      args={...args,p_workout:intent.id,p_position:intent.kind==="record"?intent.position:null,p_set:intent.kind==="record"?intent.set:null,
        p_performed:value.success?value.data.performed:null,p_weight:value.success?value.data.weight:null,p_complete:intent.kind==="complete"};
      break;
    }
  }

  try {
    const {data,error}=await access.supabase.rpc(rpc,args);
    if (error?.code==="42501") return denied;
    if (["PGRST202","42883"].includes(error?.code??"")) return errorState("Workout changes are awaiting database activation.");
    if (error?.code==="23505") return intent.kind==="exercise"||intent.kind==="template"?errorState("That name is already in use in this gym."):messages.conflict;
    if (["40001","40P01"].includes(error?.code??"")) return messages.conflict;
    if (["22P02","22023","22003","22008","23502","23514","23503"].includes(error?.code??"")) return invalid;
    if (error || typeof data!=="string" || !Object.hasOwn(messages,data)) return uncertain;
    const state=messages[data];
    if (state.status==="success") {
      revalidatePath(workoutsHref(gym,role));
      if ("id" in intent&&intent.id&&intent.kind!=="template") revalidatePath(workoutHref(gym,role,intent.id));
    }
    return state;
  } catch {
    return uncertain;
  }
}
