"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireGymRole } from "@/lib/auth/gym-access";
import { billingHref,paymentFields,precision,reversalFields,validExternalCardReference } from "@/lib/billing/model";
import { parsePlanPrice } from "@/lib/membership-plans/catalogue";

const identity={term:z.uuid(),request:z.uuid()};
const command=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("payment"),...identity,digits:precision}),
  z.strictObject({kind:z.literal("reverse"),...identity,entry:z.uuid(),digits:precision.optional()}),
  z.strictObject({kind:z.literal("recognize"),term:z.uuid()}),
]);
type Command=z.infer<typeof command>;
export type BillingFormState={status:"idle"}|{status:"success"|"error";message:string};
const fail=(message:string)=>({status:"error",message} as const);
const invalid=fail("Check the required fields and try again.");
const denied=fail("Only an authorized Gym Admin can manage billing.");
const messages:Record<string,BillingFormState>={
  recorded:{status:"success",message:"Payment recorded. The balance and receipt history are updated."},
  reversed:{status:"success",message:"Reversal recorded. The original receipt remains in history."},
  unchanged:{status:"success",message:"This transaction was already recorded."},
  recognized:{status:"success",message:"Billing obligation confirmed. No payment was recorded."},
  already_recognized:{status:"success",message:"This membership term already has a billing obligation."},
  recognition_required:fail("Confirm this term’s billing obligation before recording a payment."),
  overpayment:fail("The amount exceeds the current outstanding balance."),
  rate_limited:fail("Billing request limit reached. Try again in a minute."),
  not_found:fail("The selected membership or payment is unavailable."),
  already_reversed:fail("This receipt has already been reversed."),
  excess_correction:fail("The correction exceeds the amount remaining on the original receipt."),
  request_conflict:fail("This request changed after it was submitted. Reload before trying again."),
  duplicate_reference:fail("A payment with this external processor reference already exists in this gym."),
  invalid_card_reference:fail("Enter the external processor’s receipt reference without card details or an internal note."),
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
    if(method==="external_card" && (!validExternalCardReference(reference)||memo)) return messages.invalid_card_reference;
    Object.assign(args,{p_amount:minor,p_method:method,p_reference:reference,p_memo:memo});
  } else if(op.kind==="reverse") {
    const fields=reversalFields.safeParse(values);
    if(!fields.success) return invalid;
    args.p_memo=fields.data.memo;
    if(fields.data.amount) {
      args.p_amount=op.digits===undefined ? null : parsePlanPrice(fields.data.amount,op.digits);
      if(!args.p_amount) return fail("Enter a positive correction amount with the correct currency precision.");
    }
    if(fields.data.externalReference) {
      if(!validExternalCardReference(fields.data.externalReference)) return messages.invalid_card_reference;
      args.p_reference=fields.data.externalReference;
    }
  } else if(entries.length!==1||values.confirm!=="yes"){
    return fail("Confirm that this membership term should be billed.");
  }
  try {
    const {data,error}=op.kind==="recognize"?await access.supabase.rpc("recognize_billing_obligation",{p_gym:gym,p_term:op.term}):
      await access.supabase.rpc("record_manual_payment",{
      ...args,p_gym:gym,p_term:op.term,p_request:op.request,p_reversal:op.kind==="reverse"?op.entry:null,
    });
    if(error?.code==="42501") return denied;
    if(error?.code==="55000") return fail("An online payment is pending or needs review. Resolve it in Online payments before making a new entry.");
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
