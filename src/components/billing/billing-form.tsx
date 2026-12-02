"use client";

import { useActionState,useEffect,useRef,type ReactNode } from "react";

import type { BillingFormState } from "@/app/(portal)/gyms/[gymId]/[portal]/billing/actions";
import { OperationNotice,OperationSubmit } from "@/components/operations/form-feedback";

export const billingInput="min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";

export function BillingField({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-bold">{label}{children}</label>;
}

export function BillingForm({action,label,children}:{
  action:(status:BillingFormState,form:FormData)=>Promise<BillingFormState>;label:string;children:ReactNode;
}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"});
  const notice=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{if(state.status!=="idle") notice.current?.focus();},[state]);
  return <form action={submit} aria-busy={pending} className="min-w-0 space-y-3">
    <fieldset disabled={pending} className="min-w-0 space-y-3">{children}</fieldset>
    <OperationSubmit pending={pending}>{label}</OperationSubmit>
    {state.status!=="idle"&&!pending?<OperationNotice ref={notice} tabIndex={-1} tone={state.status}>{state.message}</OperationNotice>:null}
  </form>;
}
