"use client";

import { useActionState,useState } from "react";
import type { AvailabilityState } from "@/app/(portal)/gyms/[gymId]/[portal]/classes/availability/actions";
import { classInput } from "@/lib/classes/model";
import { Button } from "@/components/ui/button";
import { OperationNotice } from "@/components/operations/form-feedback";

export function AvailabilityForm({action,initial,permalink}:{action:(state:AvailabilityState,form:FormData)=>Promise<AvailabilityState>;
  initial?:{start:string;end:string};permalink:string}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"},permalink);
  const [start,setStart]=useState(initial?.start??"");
  const [end,setEnd]=useState(initial?.end??"");
  return <form action={submit} aria-busy={pending} className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Starts<input name="start" type="datetime-local" value={start}
        onChange={event=>setStart(event.target.value)} required disabled={pending} className={classInput}/></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Ends<input name="end" type="datetime-local" value={end}
        onChange={event=>setEnd(event.target.value)} required disabled={pending} className={classInput}/></label>
    </div>
    <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold text-sage-deep focus-visible:outline-2">Repeated local times</summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {(["start","end"] as const).map(bound=><label key={bound} className="grid gap-1.5 text-sm font-semibold">
          {bound==="start"?"Start occurrence":"End occurrence"}
          <select name={bound+"Occurrence"} className={classInput} disabled={pending}>
            <option value="">Use the only occurrence</option><option value="earlier">Earlier occurrence</option><option value="later">Later occurrence</option>
          </select>
        </label>)}
      </div>
    </details>
    {state.status!=="idle" && !pending ? <OperationNotice tone={state.status==="error"?"error":"success"}>{state.message}</OperationNotice> : null}
    <div className="flex flex-wrap gap-2">
      <Button name="intent" value="save" type="submit" disabled={pending}>{pending?"Saving…":"Save availability"}</Button>
      {initial ? <Button type="submit" name="intent" value="cancel" variant="secondary" formNoValidate disabled={pending}>Cancel window</Button> : null}
    </div>
  </form>;
}
