"use client";

import { useActionState,useState } from "react";
import type { ReceiptProfileState } from "@/app/(portal)/gyms/[gymId]/admin/settings/receipt-actions";
import { FormField,authInputClassName } from "@/components/auth/form-field";
import { OperationNotice,OperationSubmit } from "@/components/operations/form-feedback";

export function ReceiptProfileForm({action,issuer,premises,permalink}:{
  action:(state:ReceiptProfileState,form:FormData)=>Promise<ReceiptProfileState>;issuer:string;premises:string;permalink:string;
}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"},permalink);
  const [name,setName]=useState(issuer);
  const [address,setAddress]=useState(premises);
  return <form action={submit} aria-busy={pending} className="mt-4 max-w-2xl space-y-4">
    <FormField name="issuer" label="Receipt issuer name" autoComplete="organization" maxLength={160} required disabled={pending}
      value={name} onChange={event=>setName(event.target.value)} />
    <label className="grid gap-2 text-sm font-bold">Business premises or mailing address
      <textarea name="premises" autoComplete="street-address" rows={3} required maxLength={500} disabled={pending}
        className={authInputClassName+" min-h-24 py-3"} value={address} onChange={event=>setAddress(event.target.value)} />
    </label>
    {state.status!=="idle" && !pending ? <OperationNotice tone={state.status==="error"?"error":"success"}>{state.message}</OperationNotice> : null}
    <OperationSubmit pending={pending}>Save receipt issuer</OperationSubmit>
  </form>;
}
