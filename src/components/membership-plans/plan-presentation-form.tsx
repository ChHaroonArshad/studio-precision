"use client";

import Link from "next/link";
import { useActionState,useState } from "react";
import type { PlanPresentation,PlanStatusState } from "@/app/(portal)/gyms/[gymId]/admin/membership-plans/actions";
import { FormField,authInputClassName } from "@/components/auth/form-field";
import { OperationNotice,OperationSubmit } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";

export function PlanPresentationForm({action,initial,permalink,back}:{action:(state:PlanStatusState,form:FormData)=>Promise<PlanStatusState>;
  initial:PlanPresentation;permalink:string;back:string}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"},permalink);
  const [values,setValues]=useState(initial);
  return <form action={submit} aria-busy={pending} className="space-y-4">
    <FormField name="name" label="Plan name" required disabled={pending} maxLength={100} value={values.name}
      onChange={event=>setValues({...values,name:event.target.value})} />
    <label className="grid gap-2 text-sm font-bold">Description
      <textarea name="description" disabled={pending} value={values.description} onChange={event=>setValues({...values,description:event.target.value})}
        maxLength={1000} rows={4} className={authInputClassName+" min-h-24 py-3"} />
    </label>
    {state.status!=="idle" && !pending ? <OperationNotice tone={state.status==="error"?"error":"success"}>{state.message}</OperationNotice> : null}
    <div className="flex flex-wrap gap-2"><OperationSubmit pending={pending}>Save plan details</OperationSubmit>
      <Button asChild variant="secondary"><Link href={back} prefetch={false}>Back to catalogue</Link></Button></div>
  </form>;
}
