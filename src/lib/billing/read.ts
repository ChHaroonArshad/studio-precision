import "server-only";

import type { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { billingBoard,billingPageSize,receipt,type BillingView } from "./model";

type Supabase=AuthenticatedUser["supabase"];
type Result<T>={kind:"ready";data:T}|{kind:"pending"|"unavailable"|"denied"};

async function read<T>(client:Supabase,name:string,args:Record<string,unknown>,shape:z.ZodType<T>):Promise<Result<T>> {
  try {
    const {data,error}=await client.rpc(name,args,{get:true});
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

export function readReceipt(client:Supabase,gymId:string,entryId:string) {
  return read(client,"payment_receipt",{p_gym:gymId,p_entry:entryId},receipt);
}
