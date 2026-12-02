"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireGymRole } from "@/lib/auth/gym-access";
import { billingHref,paymentFields,precision,reversalFields } from "@/lib/billing/model";
import { parsePlanPrice } from "@/lib/membership-plans/catalogue";

const identity={term:z.uuid(),request:z.uuid()};
const command=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("payment"),...identity,digits:precision}),
  z.strictObject({kind:z.literal("reverse"),...identity,entry:z.uuid()}),
]);
type Command=z.infer<typeof command>;
export type BillingFormState={status:"idle"}|{status:"success"|"error";message:string};
const fail=(message:string)=>({status:"error",message} as const);
const invalid=fail("Check the required fields and try again.");
const denied=fail("Only an authorized Gym Admin can record a payment or reversal.");
const messages:Record<string,BillingFormState>={
  recorded:{status:"success",message:"Payment recorded. The balance and receipt history are updated."},
  reversed:{status:"success",message:"Reversal recorded. The original receipt remains in history."},
  unchanged:{status:"success",message:"This transaction was already recorded."},
  overpayment:fail("The amount exceeds the current outstanding balance."),
  not_found:fail("The selected membership or payment is unavailable."),
  already_reversed:fail("This receipt has already been reversed."),
  request_conflict:fail("This request changed after it was submitted. Reload before trying again."),
  settings_required:fail("Configure the gym timezone in Gym Settings first."),
  invalid,
};

export async function billingAction(gymId:string,requested:Command,_state:BillingFormState,form:FormData):Promise<BillingFormState> {
  const intent=command.safeParse(requested);
  if(typeof gymId!=="string"||!intent.success||!(form instanceof FormData)) return invalid;
  const access=await requireGymRole(gymId,"gym_admin");
  if(access.kind!=="authorized") return denied;
  const gym=access.membership.gymId;
  const entries=[...form.entries()].filter(([name])=>!name.startsWith("$ACTION_"));
  if(entries.length!==new Set(entries.map(([name])=>name)).size) return invalid;
  const values=Object.fromEntries(entries);
  const op=intent.data;
  const args:{p_amount:string|null;p_method:string|null;p_reference:string|null;p_memo:string}={
    p_amount:null,p_method:null,p_reference:null,p_memo:"",
  };
  if(op.kind==="payment") {
    const fields=paymentFields.safeParse(values);
    if(!fields.success) return invalid;
    const {amount,method,reference,memo}=fields.data;
    const minor=parsePlanPrice(amount,op.digits);
    if(!minor||(method==="bank_transfer"&&!reference)) {
      return fail("Enter a positive amount with the correct currency precision and a reference for bank transfers.");
    }
    Object.assign(args,{p_amount:minor,p_method:method,p_reference:reference,p_memo:memo});
  } else {
    const fields=reversalFields.safeParse(values);
    if(!fields.success) return invalid;
    args.p_memo=fields.data.memo;
  }
  try {
    const {data,error}=await access.supabase.rpc("record_manual_payment",{
      ...args,p_gym:gym,p_term:op.term,p_request:op.request,p_reversal:op.kind==="reverse"?op.entry:null,
    });
    if(error?.code==="42501") return denied;
    if(error?.code==="PGRST202"||error?.code==="42883") return fail("Billing is awaiting database activation.");
    if(error||typeof data!=="string"||!Object.hasOwn(messages,data)) return fail("The entry could not be confirmed. Reload the ledger before trying again.");
    const state=messages[data];
    if(state.status==="success") {
      revalidatePath(billingHref(gym,"gym_admin"));
      if(op.kind==="reverse") revalidatePath(billingHref(gym,"gym_admin")+"/"+op.entry);
    }
    return state;
  } catch {
    return fail("The entry could not be confirmed. Reload the ledger before trying again.");
  }
}
