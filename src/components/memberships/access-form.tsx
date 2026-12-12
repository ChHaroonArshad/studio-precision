"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import type { MembershipAccessResult } from "@/app/(portal)/gyms/[gymId]/admin/memberships/[termId]/actions";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";

const labels = { suspend:"Suspend access",resume:"Resume access",cancel:"Cancel this term" };
const explanations = {
  suspend:"Suspension blocks new access through this term until it is resumed or expires.",
  resume:"Resumption restores eligible access through the original expiry date.",
  cancel:"Cancellation ends access through this term immediately and cannot be undone.",
};

export function MembershipAccessForm({ action, options, revision }: {
  action:(previous:MembershipAccessResult,form:FormData)=>Promise<MembershipAccessResult>;
  options:readonly (keyof typeof labels)[]; revision:number;
}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"});
  const [draft,setDraft]=useState("");
  const [selected,setSelected]=useState<keyof typeof labels|"">("");
  const feedback=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    if(state.status!=="idle")feedback.current?.focus();
  },[state]);
  const choice=selected&&options.includes(selected)?selected:"";
  return <div className="min-w-0 space-y-3">
    {state.message ? <OperationNotice tabIndex={-1} ref={feedback} tone={state.status==="success"?"success":"error"}>{state.message}</OperationNotice>:null}
    {options.length ? <form action={submit} aria-busy={pending} className="space-y-3">
      <input type="hidden" name="revision" value={revision}/>
      <fieldset className="min-w-0 space-y-3" disabled={pending} key={revision}>
        <label className="grid gap-1.5 text-sm font-semibold">Change access
          <select name="action" value={choice} onChange={event=>setSelected(event.currentTarget.value as keyof typeof labels|"")}
            className="h-11 min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 focus-visible:outline-2" required>
            <option value="">Choose an action</option>
            {options.map(value=><option key={value} value={value}>{labels[value]}</option>)}
          </select>
        </label>
        {choice ? <p className="rounded-lg border border-gold/30 bg-gold-soft/40 p-3 text-sm" role="status">{explanations[choice]}</p>:null}
        <label className="grid gap-1.5 text-sm font-semibold">Reason
          <textarea name="reason" value={draft} onChange={event=>setDraft(event.currentTarget.value)} maxLength={500} rows={3} required
            className="rounded-lg border border-border-strong bg-surface-raised px-3 py-2 focus-visible:outline-2"/>
        </label>
        <label className="flex min-w-0 items-start gap-2 text-sm">
          <input type="checkbox" name="confirm" value="yes" className="mt-1 size-4 shrink-0 accent-sage-deep" required/>
          <span>Apply this change now. Existing bills and reservations stay in place.</span>
        </label>
      </fieldset>
      <OperationSubmit pending={pending}>Apply membership change</OperationSubmit>
    </form>:<p className="text-sm text-muted-foreground">No further access changes are available for this term.</p>}
  </div>;
}
