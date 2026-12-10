"use client";

import { CircleCheck, LoaderCircle, ScanLine } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useActionState, useEffect, useRef, type FormEvent } from "react";

import type { CheckInState } from "@/app/(portal)/gyms/[gymId]/admin/attendance/actions";
import { OperationNotice } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";

export type CheckInAction = (previous: CheckInState, form: FormData) => Promise<CheckInState>;

export function CheckInForm({ action, member, name, permalink }: { action: CheckInAction; member: string; name: string; permalink: string }) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" }, permalink);
  const reduced = useReducedMotion();
  const sending = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    sending.current = false;
    if (state.status !== "idle") feedback.current?.focus();
  }, [state]);

  function submit(event: FormEvent<HTMLFormElement>) {
    if (sending.current || pending) event.preventDefault();
    else sending.current = true;
  }

  return (
    <form action={dispatch} aria-busy={pending} className="space-y-2.5" onSubmit={submit}>
      <input name="memberId" type="hidden" value={member} />
      {/* // MOTION: Give the check-in control a slight lift and press response while its focus target stays fixed. */}
      <motion.span className="inline-flex" tabIndex={-1} whileHover={reduced || pending ? undefined : { y: -1 }}
        whileTap={reduced || pending ? undefined : { scale: 0.98 }} transition={{ duration: studioMotion.fast, ease: studioEase }}>
        <Button aria-label={pending ? "Recording check-in" : "Mark present for " + name} disabled={pending} type="submit"
          className="hover:translate-y-0">
          {pending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
            : state.status === "success" || state.status === "duplicate" ? <CircleCheck aria-hidden="true" /> : <ScanLine aria-hidden="true" />}
          {pending ? "Recording…" : "Mark present"}
        </Button>
      </motion.span>
      {pending ? <span className="sr-only" role="status">Recording check-in.</span> : null}
      {!pending && state.status !== "idle" ? <OperationNotice ref={feedback} tabIndex={-1}
        tone={state.status === "error" ? "error" : "success"}>{state.message}</OperationNotice> : null}
    </form>
  );
}
