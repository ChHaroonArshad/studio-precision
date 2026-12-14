"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { NutritionState } from "@/app/(portal)/gyms/[gymId]/[portal]/nutrition/actions";
import { OperationNotice } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";

export type NutritionAction = (state: NutritionState, formData: FormData) => Promise<NutritionState>;
export const nutritionInput = "block min-h-11 w-full min-w-0 rounded-lg border border-control-border bg-surface-raised px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";

export function NutritionForm({ action, label, children, secondary = false }: {
  action: NutritionAction; label: string; children?: ReactNode; secondary?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!pending && state.status !== "idle") feedback.current?.focus();
  }, [pending, state]);
  return <form action={submit} aria-busy={pending} className="min-w-0 space-y-3">
    {children ? <fieldset disabled={pending} className="min-w-0 space-y-4">{children}</fieldset> : null}
    <Button type="submit" variant={secondary ? "secondary" : "primary"} disabled={pending} className="h-auto min-h-11 whitespace-normal">
      {pending ? "Saving…" : label}
    </Button>
    {state.status !== "idle" && !pending ? <OperationNotice ref={feedback} tabIndex={-1} tone={state.status}>{state.message}</OperationNotice> : null}
  </form>;
}

export function NutritionField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-semibold">{label}{children}</label>;
}
