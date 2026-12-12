"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

export type MembershipAccessResult = { status: "idle" | "success" | "error"; message?: string };

const target = z.object({ gymId:z.uuid(), termId:z.uuid(), memberId:z.uuid() });
const submission = z.strictObject({
  action:z.enum(["suspend","resume","cancel"]),
  revision:z.string().regex(/^(0|[1-9]\d{0,9})$/).transform(Number).pipe(z.number().int().min(0).max(2147483646)),
  reason:z.string().trim().min(1).max(500).refine(value=>!/\p{Cc}/u.test(value)),
  confirm:z.literal("yes"),
});

export async function saveMembershipAccess(
  gymId:string,termId:string,memberId:string,_previous:MembershipAccessResult,form:FormData,
):Promise<MembershipAccessResult> {
  const unavailable={status:"error",message:"The change could not be confirmed. Refresh the term before trying again."} as const;
  const parsed=target.safeParse({gymId,termId,memberId});
  if(!parsed.success||!(form instanceof FormData))return unavailable;
  const access=await requireGymRole(gymId,"gym_admin");
  if(access.kind!=="authorized")return {status:"error",message:"Active Gym Admin access is required."};
  const entries=[...form].filter(([name])=>!name.startsWith("$ACTION_"));
  const input=submission.safeParse(Object.fromEntries(entries));
  if(!input.success||entries.length!==4)return {status:"error",message:"Choose a valid action, enter a reason and confirm the change."};
  const {action,revision,reason}=input.data;
  const gym=access.membership.gymId;
  const admin=gymPortalHref(gym,"gym_admin");
  const termPath=admin+"/memberships/"+termId;
  const {data,error}=await access.supabase.rpc("transition_membership",{
    p_gym:gym,p_term:termId,p_revision:revision,p_action:action,p_reason:reason,p_confirm:true,
  });
  if(error)return unavailable;
  if(data==="stale"||data==="invalid_transition"){
    revalidatePath(termPath);
    return {status:"error",message:"This term can no longer be changed that way. Review its current status and try again."};
  }
  if(data==="unconfigured")return {status:"error",message:"Set your gym timezone before changing membership access."};
  if(data!=="saved")return unavailable;
  for(const path of [termPath,admin,admin+"/memberships",admin+"/members/"+memberId,admin+"/attendance",admin+"/reports",gymPortalHref(gym,"member")]){
    revalidatePath(path);
  }
  return {status:"success",message:"Membership access updated. The purchased term and financial obligations are unchanged."};
}
