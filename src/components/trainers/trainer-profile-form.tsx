"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FormField, authInputClassName } from "@/components/auth/form-field";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import type { TrainerProfileState } from "@/app/(portal)/gyms/[gymId]/admin/trainers/profile-actions";
import type { TrainerProfileValues } from "@/lib/trainers/profile-model";

export function TrainerProfileForm({ action, initial, permalink }: {
  action:(state:TrainerProfileState,data:FormData)=>Promise<TrainerProfileState>;
  initial:TrainerProfileValues;
  permalink:string;
}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"},permalink);
  const [fields,setFields]=useState(state.status==="error" ? state.values??initial : initial);
  const form=useRef<HTMLFormElement>(null);
  const error=state.status==="error" && !pending ? state : null;
  useEffect(()=>{
    if (state.status==="error") form.current?.querySelector<HTMLElement>("[aria-invalid='true'],[data-error]")?.focus();
  },[state]);

  return <form ref={form} action={submit} aria-busy={pending} className="mt-4 space-y-4">
    {error?.message ? <OperationNotice data-error tabIndex={-1} tone="error">{error.message}</OperationNotice> : null}
    <div className="grid gap-4 sm:grid-cols-2">
      {([
        ["specialty","Specialty","text",120],
        ["experience","Years of professional experience","numeric",2],
        ["contactEmail","Operational email","email",254],
        ["contactPhone","Operational phone","tel",64],
      ] as const).map(([field,label,inputMode,maxLength])=><FormField key={field} name={field} label={label} inputMode={inputMode}
        maxLength={maxLength} autoComplete="off" value={fields[field]} disabled={pending} error={error?.errors?.[field]}
        onChange={event=>setFields({...fields,[field]:event.target.value})} />)}
    </div>
    <div>
      <label htmlFor="trainer-qualifications" className="mb-2 block text-sm font-bold">Qualifications summary</label>
      <textarea name="qualifications" id="trainer-qualifications" maxLength={1000} rows={3} disabled={pending}
        className={authInputClassName+" min-h-24 py-3"} value={fields.qualifications}
        aria-invalid={Boolean(error?.errors?.qualifications)} aria-describedby={error?.errors?.qualifications ? "trainer-qualifications-error" : undefined}
        onChange={event=>setFields({...fields,qualifications:event.target.value})} />
      {error?.errors?.qualifications ? <p className="mt-1 text-sm text-danger" id="trainer-qualifications-error" role="alert">{error.errors.qualifications}</p> : null}
    </div>
    <OperationSubmit pending={pending}>Save trainer profile</OperationSubmit>
    {state.status==="success" && !pending ? <OperationNotice tone="success">Trainer profile saved.</OperationNotice> : null}
  </form>;
}
