"use client";

import { useActionState,useEffect,useRef,useState,type ReactNode } from "react";

import type { ClassFormState } from "@/app/(portal)/gyms/[gymId]/[portal]/classes/actions";
import { OperationNotice,OperationSubmit } from "@/components/operations/form-feedback";
import { classInput,type ClassType } from "@/lib/classes/model";

export function ClassField({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-bold">{label}{children}</label>;
}

export function ScheduleFields({ types, timezone, selected, localStart, edit }: {
  types: ClassType[]; timezone: string; selected: string; localStart?: string; edit: boolean;
}) {
  const [type,setType]=useState(selected);
  const [start,setStart]=useState(localStart??"");
  const [weeks,setWeeks]=useState("1");
  const [occurrence,setOccurrence]=useState("");
  return <>
    <ClassField label="Class type"><select name="type" className={classInput} value={type} onChange={e=>setType(e.target.value)} required>
      <option value="" disabled>Choose an active class type</option>
      {types.map(item=><option key={item.id} value={item.id+":"+item.revision}>{item.title}</option>)}
    </select></ClassField>
    <ClassField label={"Local start · "+timezone}><input name="start" className={classInput} type="datetime-local"
      value={start} onChange={e=>setStart(e.target.value)} required /></ClassField>
    <ClassField label="If the local time repeats">
      <select name="occurrence" className={classInput} value={occurrence} onChange={e=>setOccurrence(e.target.value)} aria-describedby="class-clock-help">
        <option value="">Ask me to choose</option><option value="earlier">Earlier occurrence</option><option value="later">Later occurrence</option>
      </select>
    </ClassField>
    <p id="class-clock-help" className="text-xs text-muted-foreground">When clocks go back, the same wall time can occur twice. The choice applies across the weekly series.</p>
    {edit?<input type="hidden" name="weeks" value="1" />:<ClassField label="Repeat weekly">
      <select name="weeks" className={classInput} value={weeks} onChange={e=>setWeeks(e.target.value)}>
        <option value="1">One session</option>{[2,3,4,5,6,7,8].map(value=><option key={value} value={value}>{value} weekly sessions</option>)}
      </select>
    </ClassField>}
  </>;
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
