"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useActionState, useEffect, useRef, type FormEvent } from "react";

import type { TrainerAssignmentState } from "@/app/(portal)/gyms/[gymId]/admin/trainers/actions";
import { OperationNotice } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";

export function TrainerAssignmentForm({ action, options, current, active, permalink }: {
  action: (state: TrainerAssignmentState, form: FormData) => Promise<TrainerAssignmentState>;
  options: { id: string; label: string }[];
  current: string | null;
  active: boolean;
  permalink: string;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const reduced = useReducedMotion();
  const sending = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    sending.current = false;
    if (state.status !== "idle") feedback.current?.focus();
  }, [state]);

  function startSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || sending.current) event.preventDefault();
    else sending.current = true;
  }

  return (
    <div className="space-y-3" aria-busy={pending}>
      {active && options.length ? (
        <form action={dispatch} onSubmit={startSubmit} className="space-y-2.5">
          <label htmlFor="primary-trainer" className="block text-sm font-bold text-foreground">Choose an active trainer</label>
          <select className="h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised pr-8 pl-3 text-sm text-foreground transition-colors hover:border-sage focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
            defaultValue={options.some(option => option.id === current) ? current ?? "" : ""} disabled={pending} id="primary-trainer" key={current ?? "unassigned"} name="trainerId" required>
            <option value="" disabled>Select trainer</option>
            {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
          {/* // MOTION: Keep the native submit button's tab stop consistent when reduced motion disables press feedback. */}
          <Button asChild size="lg" className="hover:translate-y-0">
            <motion.button type="submit" tabIndex={0} disabled={pending} whileHover={pending || reduced ? undefined : { y: -1 }}
              whileTap={pending || reduced ? undefined : { scale: 0.98 }} transition={{ duration: studioMotion.fast, ease: studioEase }}>
              {pending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowRight aria-hidden="true" />}
              {pending ? "Saving…" : current ? "Save trainer" : "Assign trainer"}
            </motion.button>
          </Button>
        </form>
      ) : <p className="text-sm leading-relaxed text-muted-foreground">{active ? "No active trainers are available to assign." : "Archived members cannot be assigned a trainer."}</p>}
      {current ? (
        <form action={dispatch} onSubmit={startSubmit} className="border-t border-border pt-3">
          <input name="trainerId" type="hidden" value="" />
          <Button type="submit" variant="secondary" disabled={pending}>End assignment</Button>
        </form>
      ) : null}
      {pending ? <p className="sr-only" role="status">Saving trainer assignment.</p> : null}
      {!pending && state.status !== "idle" ? (
        <OperationNotice ref={feedback} tabIndex={-1} tone={state.status}>{state.message}</OperationNotice>
      ) : null}
    </div>
  );
}
