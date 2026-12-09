"use client";

import { ArrowDown, ArrowRight, ArrowUp, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import type { WorkoutFormState } from "@/app/(portal)/gyms/[gymId]/[portal]/workouts/actions";
import { OperationNotice } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";
import type { Exercise, TemplateItem } from "@/lib/workouts/model";

export const workoutField = "min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base text-foreground placeholder:text-muted-foreground hover:border-sage focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";

export function WorkoutField({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-bold text-foreground">{label}{children}</label>;
}

export function WorkoutForm({action,label,children,disabled=false,secondary=false}:{
  action:(state:WorkoutFormState,data:FormData)=>Promise<WorkoutFormState>;label:string;children?:ReactNode;disabled?:boolean;secondary?:boolean;
}) {
  const [state,dispatch,pending]=useActionState(action,{status:"idle"});
  const [invalidDateRange,setInvalidDateRange]=useState(false);
  const reduced=useReducedMotion();
  const sending=useRef(false);
  const feedback=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{sending.current=false;if(state.status!=="idle") feedback.current?.focus();},[state]);
  useEffect(()=>{if(invalidDateRange) feedback.current?.focus();},[invalidDateRange]);
  function submit(event:FormEvent<HTMLFormElement>) {
    if (sending.current||pending||disabled) {
      event.preventDefault();
      return;
    }
    const fields=event.currentTarget.elements;
    const start=fields.namedItem("date");
    const end=fields.namedItem("through");
    if (start instanceof HTMLInputElement && end instanceof HTMLInputElement && start.value && end.value && end.value<start.value) {
      event.preventDefault();
      setInvalidDateRange(true);
      feedback.current?.focus();
      return;
    }
    setInvalidDateRange(false);
    sending.current=true;
  }

  return <form action={dispatch} aria-busy={pending} className="space-y-3" onSubmit={submit}>
    {children ? <fieldset disabled={pending} className="min-w-0 space-y-3">{children}</fieldset> : null}
    {/* // MOTION: Animate the actual submit target so keyboard focus stays on the button; skip movement in reduced-motion mode. */}
    <Button asChild variant={secondary?"secondary":"primary"} className="hover:translate-y-0">
      <motion.button type="submit" tabIndex={0} disabled={pending||disabled} whileHover={pending||disabled||reduced?undefined:{y:-1}}
        whileTap={pending||disabled||reduced?undefined:{scale:0.98}} transition={{duration:studioMotion.fast,ease:studioEase}}>
        {pending?<LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />:<ArrowRight aria-hidden="true" />}
        {pending?"Saving…":label}
      </motion.button>
    </Button>
    {pending?<p className="sr-only" role="status">Saving workout changes.</p>:null}
    {!pending&&(invalidDateRange?<OperationNotice ref={feedback} tabIndex={-1} tone="error">Choose a target end date on or after the start date.</OperationNotice>:
      state.status!=="idle"?<OperationNotice ref={feedback} tabIndex={-1} tone={state.status}>{state.message}</OperationNotice>:null)}
  </form>;
}

type Draft = {key:string;exercise_id:string;sets:string;target:string;rest_seconds:string;weight_kg:string;notes:string};

export function PrescriptionBuilder({exercises,initial}:{exercises:Pick<Exercise,"id"|"name"|"kind">[];initial:TemplateItem[]}) {
  const reduced=useReducedMotion();
  const fresh=(key:string):Draft=>({key,exercise_id:exercises[0]?.id??"",sets:"3",target:exercises[0]?.kind==="timed"?"30":"10",rest_seconds:"60",weight_kg:"",notes:""});
  const [drafts,setDrafts]=useState<Draft[]>(()=>initial.length?initial.map(item=>({key: "initial-"+item.position,exercise_id:item.exercise_id,
    sets:String(item.sets),target:String(item.target),rest_seconds:String(item.rest_seconds),weight_kg:item.weight_kg??"",notes:item.notes})):[fresh("first")]);
  function update(key:string,patch:Partial<Draft>) {
    setDrafts(rows=>rows.map(row=>row.key===key?{...row,...patch}:row));
  }
  function move(index:number,direction:number) {
    setDrafts(rows=>{const next=[...rows];[next[index],next[index+direction]]=[next[index+direction],next[index]];return next;});
  }

  return <div className="space-y-3 border-t border-border pt-4">
    <input name="items" type="hidden" value={JSON.stringify(drafts.map(({key,...item})=>{void key;return item;}))} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-extrabold text-foreground">Exercise order</h3>
      <Button type="button" variant="secondary" size="sm" disabled={drafts.length>=20} onClick={()=>setDrafts(rows=>[...rows,fresh(crypto.randomUUID())])}><Plus aria-hidden="true" />Add exercise</Button>
    </div>
    <ol className="space-y-3">
      {drafts.map((row,index)=>{
        const exercise=exercises.find(item=>item.id===row.exercise_id);
        const timed=exercise?.kind==="timed";
        return (
          // MOTION: Move the ordered cards into their new positions after a keyboard or pointer reorder without animating reduced-motion layouts.
          <motion.li key={row.key} layout={reduced?false:"position"} initial={false} transition={{duration:studioMotion.control,ease:studioEase}}
            className="space-y-3 rounded-xl border border-border bg-background/60 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="rounded-full bg-sage-soft px-2.5 py-1 text-xs font-extrabold text-sage-deep">Exercise {index+1}</p>
              <div className="flex gap-1.5">
                <Button type="button" variant="icon" disabled={index===0} aria-label={`Move exercise ${index+1} up`} onClick={()=>move(index,-1)}><ArrowUp aria-hidden="true" /></Button>
                <Button type="button" variant="icon" disabled={index===drafts.length-1} aria-label={`Move exercise ${index+1} down`} onClick={()=>move(index,1)}><ArrowDown aria-hidden="true" /></Button>
                <Button type="button" variant="icon" disabled={drafts.length===1} aria-label={`Remove exercise ${index+1}`} onClick={()=>setDrafts(rows=>rows.filter(item=>item.key!==row.key))}><Trash2 aria-hidden="true" /></Button>
              </div>
            </div>
            <WorkoutField label="Library exercise"><select className={workoutField} value={row.exercise_id} required onChange={event=>{
              const id=event.target.value;
              update(row.key,{exercise_id:id,target:exercises.find(item=>item.id===id)?.kind==="timed"?"30":"10"});
            }}>{exercises.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></WorkoutField>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <WorkoutField label="Sets"><input className={workoutField} type="number" min={1} max={20} value={row.sets} required onChange={event=>update(row.key,{sets:event.target.value})} /></WorkoutField>
              <WorkoutField label={timed?"Seconds":"Reps"}><input className={workoutField} type="number" min={1} max={timed?3600:999} value={row.target} required onChange={event=>update(row.key,{target:event.target.value})} /></WorkoutField>
              <WorkoutField label="Weight (kg)"><input className={workoutField} inputMode="decimal" pattern="[0-9]{1,4}([.][0-9]{1,2})?" value={row.weight_kg} onChange={event=>update(row.key,{weight_kg:event.target.value})} placeholder="Optional" /></WorkoutField>
              <WorkoutField label="Rest (sec)"><input className={workoutField} type="number" min={0} max={3600} required value={row.rest_seconds} onChange={event=>update(row.key,{rest_seconds:event.target.value})} /></WorkoutField>
            </div>
            <WorkoutField label="Coaching notes"><textarea className={workoutField} rows={2} maxLength={1000} value={row.notes} onChange={event=>update(row.key,{notes:event.target.value})} placeholder="Optional cues for this workout" /></WorkoutField>
          </motion.li>
        );
      })}
    </ol>
  </div>;
}
