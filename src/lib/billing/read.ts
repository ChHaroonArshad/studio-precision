import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { billingBoard,billingPageSize,defaultLedgerFilters,ledgerEntry,receipt,type BillingView,type LedgerFilters } from "./model";

type Supabase=AuthenticatedUser["supabase"];
type Result<T>={kind:"ready";data:T}|{kind:"pending"|"unavailable"|"denied"};

async function read<T>(client:Supabase,name:string,args:Record<string,unknown>,shape:z.ZodType<T>,get=true):Promise<Result<T>> {
  try {
    const {data,error}=await client.rpc(name,args,{get});
    if(error?.code==="42501") return {kind:"denied"};
    if(error) return {kind:["PGRST202","42883","42P01"].includes(error.code)?"pending":"unavailable"};
    const parsed=shape.safeParse(data);
    return parsed.success?{kind:"ready",data:parsed.data}:{kind:"unavailable"};
  } catch {
    return {kind:"unavailable"};
  }
}

export function readBillingBoard(client:Supabase,gymId:string,view:BillingView,q:string,from:string|null,to:string|null,page:number) {
  return read(client,"billing_workspace",{p_gym:gymId,p_view:view,p_search:q,p_from:from??undefined,p_to:to??undefined,
    p_offset:(page-1)*billingPageSize},billingBoard);
}

export async function readAdminPaymentHistory(client:Supabase,gymId:string,q:string,from:string|null,to:string|null,page:number,
  filters:LedgerFilters=defaultLedgerFilters) {
  const {method,status,sort}=filters;
  const result=await read(client,"admin_payment_history",{
    p_gym:gymId,p_search:q,p_from:from,p_to:to,p_method:method,p_status:status,p_sort:sort,p_offset:(page-1)*billingPageSize,
  },billingBoard,false);
  if (result.kind==="pending" && method==="all" && status==="all" && sort==="newest") {
    return readBillingBoard(client,gymId,"ledger",q,from,to,page);
  }
  return result;
}

export function readReceipt(client:Supabase,gymId:string,entryId:string) {
  return read(client,"payment_receipt",{p_gym:gymId,p_entry:entryId},receipt);
}

const totalMinor = z.string().regex(/^-?\d{1,25}$/);
const allocatedEntries = z.array(ledgerEntry.omit({ full_name:true, member_number:true }).extend({
  reversed_by:z.uuid().nullable(), timezone:z.string(),
})).max(billingPageSize+1);
const memberFinance = z.object({
  balances: z.array(z.object({ currency: z.string().regex(/^[A-Z]{3}$/), digits: z.number().int().min(0).max(3),
    billed: totalMinor, paid: totalMinor, outstanding: totalMinor })),
  entries: allocatedEntries,
});

export function readAdminMemberFinance(client: Supabase, gymId: string, memberId: string, page: number) {
  return read(client,"admin_member_finance",{p_gym:gymId,p_member:memberId,p_page:page},memberFinance);
}

export function readAdminTermAllocations(client: Supabase,gymId: string,termId: string,page: number) {
  return read(client,"admin_term_allocations",{p_gym:gymId,p_term:termId,p_page:page},allocatedEntries);
}
