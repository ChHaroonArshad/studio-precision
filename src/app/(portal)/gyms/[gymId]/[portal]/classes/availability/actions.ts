"use server";

import { refresh,revalidatePath } from "next/cache";
import { z } from "zod";
import { requireGymRole } from "@/lib/auth/gym-access";
import { classesHref,localClassTime } from "@/lib/classes/model";

export type AvailabilityState = {status:"idle"} | {status:"error"|"success";message:string};

export async function saveAvailability(gymId:string,role:"gym_admin"|"trainer",trainerId:string,id:string|null,revision:number|null,
  _previous:AvailabilityState,form:FormData):Promise<AvailabilityState> {
  refresh();
  if (role!=="gym_admin" && role!=="trainer") return {status:"error",message:"Staff access is required."};
  const access=await requireGymRole(gymId,role);
  if (access.kind!=="authorized" || !z.uuid().safeParse(trainerId).success || (role==="trainer" && access.userId!==trainerId)) {
    return {status:"error",message:"Staff access is required for this trainer."};
  }
  const keys=["start","end","startOccurrence","endOccurrence","intent"] as const;
  if ([...form.keys()].some(key=>!keys.some(field=>field===key) && !key.startsWith("$ACTION_")) ||
      keys.some(key=>form.getAll(key).length>1)) return {status:"error",message:"This form is invalid. Reload and try again."};
  const cancel=form.get("intent")==="cancel";
  const occurrence=z.enum(["","earlier","later"]);
  const start=localClassTime.safeParse(form.get("start")), end=localClassTime.safeParse(form.get("end"));
  const startOccurrence=occurrence.safeParse(form.get("startOccurrence")??"");
  const endOccurrence=occurrence.safeParse(form.get("endOccurrence")??"");
  if ((!cancel && (!start.success || !end.success || !startOccurrence.success || !endOccurrence.success)) || (cancel && !id)) {
    return {status:"error",message:"Choose a valid gym-local start and end."};
  }
  const {membership,supabase}=access;
  const fallback={status:"error",message:"The availability change could not be confirmed. Reload the schedule before trying again."} as const;
  try {
    const {data,error}=await supabase.rpc("save_trainer_availability",{
      p_gym:membership.gymId,p_trainer:trainerId,p_id:id,p_revision:revision,
      p_start:cancel?null:start.data,p_end:cancel?null:end.data,p_start_occurrence:startOccurrence.data||null,
      p_end_occurrence:endOccurrence.data||null,p_cancel:cancel,
    });
    if (error) return fallback;
    if (data==="saved" || data==="cancelled") {
      revalidatePath(classesHref(membership.gymId,role)+"/availability");
      revalidatePath(classesHref(membership.gymId,"gym_admin")+"/calendar");
      return {status:"success",message:data==="saved"?"Availability saved.":"Availability cancelled. The record was kept."};
    }
    const messages:Record<string,string>={
      booked_conflict:"Keep the window that covers an existing session or reschedule that session first.",
      overlap:"This window overlaps another window for this trainer.",
      stale:"This window changed or has already started. Review the latest availability.",
      ambiguous_time:"Choose the earlier or later occurrence for any repeated local time.",
      invalid_time:"One of those times does not exist in the gym timezone. Choose another time.",
      invalid:"Choose a future start and end on the same gym-local date.",
      trainer_unavailable:"The trainer is no longer active in this gym.",
      settings_required:"Configure the gym timezone before setting availability.",
    };
    return {status:"error",message:typeof data==="string" ? messages[data]??fallback.message : fallback.message};
  } catch {
    return fallback;
  }
}
