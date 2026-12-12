"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { ArchiveMemberState } from "@/app/(portal)/gyms/[gymId]/admin/members/[memberId]/archive-actions";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";

export function ArchiveMemberForm({action,permalink}:{action:(state:ArchiveMemberState,form:FormData)=>Promise<ArchiveMemberState>;permalink:string}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"},permalink);
  const [reason,setReason]=useState(state.status==="error"?state.reason??"":"");
  const feedback=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{ if(state.status!=="idle") feedback.current?.focus(); },[state]);
  return <details className="mt-4 rounded-xl border border-border p-4" open={state.status!=="idle" || undefined}>
    <summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2">Archive member</summary>
    <form action={submit} aria-busy={pending} className="mt-3 space-y-3">
      <p className="text-sm text-muted-foreground">Archiving ends the current Trainer assignment and releases future class seats. Membership, payment, attendance and workout history are retained.</p>
      {state.status!=="idle" && !pending ? <OperationNotice ref={feedback} tabIndex={-1} tone={state.status==="success"?"success":"error"}>{state.message}</OperationNotice> : null}
      {state.status!=="success" ? <>
        <label className="grid gap-1.5 text-sm font-semibold">Reason for archiving
          <textarea name="reason" autoComplete="off" maxLength={500} required disabled={pending} value={reason} onChange={event=>setReason(event.target.value)}
            className="min-h-24 rounded-lg border border-border-strong bg-surface-raised p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep" />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input name="confirm" value="yes" type="checkbox" required disabled={pending} className="mt-0.5 size-4 accent-sage-deep" />
          Archive this member and preserve their history.
        </label>
        <OperationSubmit pending={pending}>Confirm archive</OperationSubmit>
      </> : null}
    </form>
  </details>;
}
