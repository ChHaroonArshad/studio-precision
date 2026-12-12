import { z } from "zod";

import { gymPortalHref,type GymRole } from "@/config/portals";
import { isCalendarDate } from "@/lib/memberships/dates";

const id=z.uuid();
const text=z.string();
const cents=text.regex(/^\d{1,12}$/);
const date=text.refine(isCalendarDate);
export const precision=z.number().int().min(0).max(3);
const method=z.enum(["cash","bank_transfer","external_card"]);
const common={id,plan_name:text,full_name:text,member_number:text,currency:text.regex(/^[A-Z]{3}$/),currency_minor_digits:precision};

export const obligation=z.object({...common,starts_on:date,ends_before:date,price_minor:cents,paid_minor:cents,outstanding_minor:cents});
export const ledgerEntry=z.object({...common,obligation_id:id,receipt_number:text.regex(/^[1-9]\d*$/),amount_minor:cents,
  method:z.enum(["cash","bank_transfer","online","external_card"]),reference:text.nullable(),reversal_of:id.nullable(),recorded_on:date,
  status:z.enum(["recorded","reversed","partially_reversed","reversal"]).optional()});
export const receipt=ledgerEntry.extend({recorded_at:z.iso.datetime({offset:true}),timezone:text,memo:text.nullable(),reversed_by:id.nullable(),
  recorder_label:z.string().min(1).max(120).optional(),issuer_name:text.nullable().optional(),issuer_premises:text.nullable().optional(),
  reversed_minor:cents.optional(),corrections:z.array(z.object({id,amount_minor:cents,recorded_on:date,reference:text.nullable()})).max(12).optional()});
export const billingBoard=z.object({entries:z.array(ledgerEntry),obligations:z.array(obligation)});
export const paymentFields=z.strictObject({amount:text.trim().min(1).max(24),method,
  reference:text.trim().max(120),memo:text.trim().max(500)});
export const reversalFields=z.strictObject({memo:text.trim().min(1).max(500),amount:text.trim().max(24).optional(),
  externalReference:text.trim().max(80).optional()});
export type LedgerEntry=z.infer<typeof ledgerEntry>;
export type Obligation=z.infer<typeof obligation>;
export type BillingView="balances"|"ledger"|"unbilled";
export function validExternalCardReference(reference:string) {
  return /^[a-z0-9_-]{6,80}$/i.test(reference) && /[a-z]/i.test(reference) && reference.replace(/[^0-9]/g,"").length<12;
}
export const billingPageSize=12;
export const billingInput="min-h-11 w-full min-w-0 rounded-lg border border-[#8d7e6b] bg-surface-raised px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";

export function paymentMethodName(method: LedgerEntry["method"]) {
  return { cash: "Cash", bank_transfer: "Bank transfer", online: "Online payment", external_card: "External card" }[method];
}

const ledgerFilters=z.object({
  method:z.enum(["all","cash","bank_transfer","online","external_card"]),
  status:z.enum(["all","recorded","reversed","partially_reversed","reversal"]),
  sort:z.enum(["newest","oldest"]),
});
export type LedgerFilters=z.infer<typeof ledgerFilters>;
export const defaultLedgerFilters: LedgerFilters={method:"all",status:"all",sort:"newest"};

export function parseLedgerFilters(query: Record<string,unknown>) {
  return ledgerFilters.safeParse({
    method:query.method??"all",status:query.status??"all",sort:query.sort??"newest",
  }).data??null;
}

export function ledgerEntryLabel(entry: Pick<LedgerEntry,"method"|"reversal_of"|"reference"|"status">) {
  if (entry.reversal_of) return entry.method==="online"?"Refund":entry.reference?"External refund recorded":"Reversal";
  if (entry.status==="partially_reversed") return "Partially reversed";
  return entry.status==="reversed"?"Reversed payment":"Payment";
}

export function billingHref(gymId:string,role:GymRole,query:Record<string,string|number|undefined>={}) {
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(query)) if(value!==undefined&&value!=="") params.set(key,String(value));
  return gymPortalHref(gymId,role)+"/billing"+(params.size?"?"+params:"");
}

export function paymentReceiptHref(gymId:string,role:GymRole,entryId:string,query:Record<string,string|number|undefined>={}) {
  const [base,search]=billingHref(gymId,role,query).split("?");
  return base+"/"+entryId+(search?"?"+search:"");
}

export function receiptLabel(number:string) {
  return "SP-"+number.padStart(6,"0");
}

export function billingStatus(term:Obligation) {
  if(term.outstanding_minor==="0") return "Paid";
  return term.paid_minor==="0"?"Outstanding":"Partially paid";
}
