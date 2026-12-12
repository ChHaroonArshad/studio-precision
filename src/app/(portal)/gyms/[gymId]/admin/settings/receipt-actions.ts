"use server";

import { refresh,revalidatePath } from "next/cache";
import { z } from "zod";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymSettingsHref } from "@/lib/gyms/settings";

export type ReceiptProfileState = {status:"idle"} | {status:"success"|"error";message:string};

export async function saveReceiptProfile(gymId:string,revision:string|null,_previous:ReceiptProfileState,form:FormData):Promise<ReceiptProfileState> {
  refresh();
  const access=await requireGymRole(gymId,"gym_admin");
  if(access.kind!=="authorized") return {status:"error",message:"Gym Admin access is required."};
  const fields=["issuer","premises"] as const;
  if(fields.some(key=>form.getAll(key).length!==1) || [...form.keys()].some(key=>!fields.some(field=>field===key) && !key.startsWith("$ACTION_"))
    || (revision!==null && !z.iso.datetime({offset:true}).safeParse(revision).success)) {
    return {status:"error",message:"Reopen Gym Settings and try again."};
  }
  const parsed=z.object({
    issuer:z.string().trim().min(1).max(160).refine(value=>!/[\u0000-\u001f\u007f]/.test(value)),
    premises:z.string().trim().min(1).max(500).refine(value=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)),
  }).safeParse({issuer:form.get("issuer"),premises:form.get("premises")});
  if(!parsed.success) return {status:"error",message:"Enter the issuer name and public business premises."};
  const {supabase,membership}=access;
  const gym=membership.gymId;
  const values={issuer_name:parsed.data.issuer,premises:parsed.data.premises};
  const failure={status:"error",message:"The profile changed or could not be saved. Review Gym Settings before trying again."} as const;
  try {
    const result=revision===null ? await supabase.from("gym_receipt_profiles").insert({gym_id:gym,...values})
      : await supabase.from("gym_receipt_profiles").update(values,{count:"exact"}).eq("gym_id",gym).eq("updated_at",revision);
    if(result.error || (revision===null ? result.status!==201 : result.count!==1)) return failure;
  } catch {
    return failure;
  }
  revalidatePath(gymSettingsHref(gym));
  return {status:"success",message:"Receipt issuer saved for newly recorded transactions."};
}
