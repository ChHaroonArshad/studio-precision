"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { isGymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { classesHref,classSessionInput,classTypeInput } from "@/lib/classes/model";

const uuid=z.uuid();
const revision=z.number().int().min(1).max(2_147_483_647);
const existing={id:uuid,revision};
const optional={id:uuid.nullable(),revision:revision.nullable()};
const command=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("type"),...optional}),
  z.strictObject({kind:z.literal("session"),...optional}),
  z.strictObject({kind:z.literal("reschedule"),...existing}),
  z.strictObject({kind:z.literal("cancel_session"),...existing}),
  z.strictObject({kind:z.literal("book"),...existing,request:uuid}),
  z.strictObject({kind:z.literal("release"),...existing,booking:uuid}),
  z.strictObject({kind:z.literal("waitlist"),...existing,entry:uuid.nullable(),request:uuid,
    operation:z.enum(["join","leave","accept"])}),
]);
type Command=z.infer<typeof command>;
export type ClassFormState={status:"idle"}|{status:"success"|"error";message:string};
const fail=(message:string)=>({status:"error",message} as const);
const bad=fail("Check the required fields and try again.");
const denied=fail("This action is unavailable for your current role.");
const messages:Record<string,ClassFormState>={
  saved:{status:"success",message:"Schedule changes saved."},
  rescheduled:{status:"success",message:"Class rescheduled. Confirmed bookings were kept and a schedule update was queued."},
  schedule_unchanged:{status:"success",message:"The class is already scheduled for that time."},
  booked_member_ineligible:fail("That date is outside the eligible membership dates for a confirmed booking. Choose another date."),
  booked_member_conflict:fail("A booked member has another confirmed class at that time. Choose another time."),
  outside_hours:fail("The class must fit inside the gym’s opening hours."),
  ambiguous_time:fail("This local time repeats when the clocks change. Choose the earlier or later occurrence."),
  class_cancelled:{status:"success",message:"Class cancelled. Its booking history is preserved."},
  booked:{status:"success",message:"Your place is booked."},
  waiting:{status:"success",message:"You joined the waitlist."},
  offered:{status:"success",message:"An offer is available. Confirm it before the deadline."},
  accepted:{status:"success",message:"This offer was already accepted."},
  left:{status:"success",message:"You left the waitlist."},
  expired:fail("This offer has expired. Check the schedule for available places."),
  class_changed:fail("The session changed. Check the updated schedule."),
  ineligible:fail("Your eligibility changed. Check your active member record and membership dates."),
  waitlist_offer:fail("You have a seat offer. Confirm it through the waitlist card."),
  waitlisted:fail("You are on the waitlist. Offers follow the order members joined."),
  seat_available:fail("A place is available. Book it directly from the class card."),
  booking_cancelled:{status:"success",message:"Booking cancelled. Your seat was released."},
  unchanged:{status:"success",message:"This booking request was already recorded."},
  full:fail("This class is full. Refresh the schedule to see other sessions."),
  already_booked:fail("You already have a booking for this class."),
  not_eligible:fail("You need an active membership term that covers the class date."),
  closed:fail("This session has started or has been cancelled."),
  no_member:fail("An active linked member record is required."),
  stale:fail("This record changed. Reload the schedule and try again."),
  stale_type:fail("This class type changed or became inactive. Choose an active class type."),
  has_history:fail("This session has booking history. Reload and use Reschedule to keep the published class details and bookings."),
  trainer_unavailable:fail("Choose an active instructor for this class."),
  settings_required:fail("Configure the gym timezone and opening hours in Gym Settings first."),
  invalid_time:fail("Choose a future gym-local time that can be scheduled."),
};

export async function classAction(gymId:string,role:string,requested:Command,_state:ClassFormState,form:FormData):Promise<ClassFormState> {
  const intent=command.safeParse(requested);
  if(typeof gymId!=="string"||!isGymRole(role)||!intent.success||!(form instanceof FormData)) return bad;
  const op=intent.data;
  const memberAction=op.kind==="book"||op.kind==="release"||op.kind==="waitlist";
  if(role!==(memberAction?"member":"gym_admin")) return denied;
  const access=await requireGymRole(gymId,role);
  if(access.kind!=="authorized") return denied;
  const gym=access.membership.gymId;
  const entries=[...form.entries()].filter(([name])=>!name.startsWith("$ACTION_"));
  if(new Set(entries.map(([name])=>name)).size!==entries.length) return bad;
  const values=Object.fromEntries(entries);
  let rpc:string;
  let args:Record<string,unknown>={p_gym:gym};
  if(op.kind==="type"){
    const data=classTypeInput.safeParse(values);
    if(!data.success) return fail("Enter a title, an active instructor, 5–240 minutes, and 1–100 places.");
    const input=data.data;
    rpc="save_class_type";
    args={...args,p_id:op.id,p_revision:op.revision,p_title:input.title,p_description:input.description,
      p_minutes:input.minutes,p_capacity:input.capacity,p_trainer:input.trainer,p_active:input.active==="active"};
  } else if(op.kind==="session"){
    const data=classSessionInput.safeParse(values);
    if(!data.success) return bad;
    const {type,start,weeks,occurrence}=data.data;
    rpc="save_class_session";
    args={...args,p_id:op.id,p_revision:op.revision,p_type:type[0],p_type_revision:type[1],p_local_start:start,p_weeks:weeks,p_occurrence:occurrence||null};
  } else if (op.kind==="reschedule") {
    const data=classSessionInput.pick({start:true,occurrence:true}).safeParse(values);
    if(!data.success) return bad;
    rpc="reschedule_booked_class";
    args={...args,p_session:op.id,p_revision:op.revision,p_local_start:data.data.start,p_occurrence:data.data.occurrence||null};
  } else {
    if(entries.length) return bad;
    if(op.kind==="cancel_session"){
      rpc="cancel_class_session";
      args={...args,p_id:op.id,p_revision:op.revision};
    } else if (op.kind==="waitlist") {
      if (op.operation!=="join" && !op.entry) return bad;
      rpc="class_waitlist_action";
      args={...args,p_session:op.id,p_revision:op.revision,p_entry:op.entry,p_request:op.request,p_action:op.operation};
    } else {
      rpc="change_class_booking";
      args={...args,p_session:op.id,p_revision:op.revision,p_request:op.kind==="book"?op.request:null,p_cancel:op.kind==="release"?op.booking:null};
    }
  }
  try {
    const {data,error}=await access.supabase.rpc(rpc,args);
    if(error?.code==="42501") return denied;
    if(error?.code==="23514" && memberAction) return fail("The available seats changed. Refresh the schedule to see the current offers.");
    if(error?.code==="23P01") return fail("This instructor already has a class that overlaps the selected time.");
    if(error?.code==="PAV01") return fail("Choose a time inside the instructor’s availability window for that day.");
    if(error?.code==="22008") return fail("Each class must fit inside the gym’s opening hours.");
    if(error?.code==="22007") return messages.invalid_time;
    if(error?.code==="P1301") return fail("This local time repeats when the clocks change. Choose the earlier or later occurrence and try again.");
    if(error?.code==="23505") return fail("That class type name is already in use.");
    if(error?.code==="PGRST202"||error?.code==="42883") return fail("Class scheduling is awaiting database activation.");
    if(error||typeof data!=="string"||!Object.hasOwn(messages,data)) return fail("The change could not be confirmed. Reload before trying again.");
    const result=messages[data];
    if(result.status==="success" || op.kind==="waitlist") revalidatePath(classesHref(gym,role));
    return result;
  } catch {
    return fail("The change could not be confirmed. Reload before trying again.");
  }
}
