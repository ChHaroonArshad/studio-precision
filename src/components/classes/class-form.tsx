"use client";

import { useActionState,useEffect,useRef,type ReactNode } from "react";

import type { ClassFormState } from "@/app/(portal)/gyms/[gymId]/[portal]/classes/actions";
import { OperationNotice,OperationSubmit } from "@/components/operations/form-feedback";

export const classInput="min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";

export function ClassField({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-bold">{label}{children}</label>;
}

export function ClassForm({action,label,children}:{
  action:(state:ClassFormState,data:FormData)=>Promise<ClassFormState>; label:string; children?:ReactNode;
}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"});
  const feedback=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{if(state.status!=="idle") feedback.current?.focus();},[state]);
  return <form action={submit} className="min-w-0 space-y-3" aria-busy={pending}>
    {children?<fieldset disabled={pending} className="min-w-0 space-y-3">{children}</fieldset>:null}
    <OperationSubmit pending={pending}>{label}</OperationSubmit>
    {state.status!=="idle"&&!pending?<OperationNotice tone={state.status} ref={feedback} tabIndex={-1}>{state.message}</OperationNotice>:null}
  </form>;
}
