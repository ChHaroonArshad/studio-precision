"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { saveProgress } from "@/app/(portal)/gyms/[gymId]/[portal]/progress/actions";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";

type Bound = (state: Parameters<typeof saveProgress>[3], data: FormData) => ReturnType<typeof saveProgress>;
export const fieldStyle = "min-h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-base sm:text-sm";

export function ProgressForm({ action, label, children }: { action: Bound; label: string; children: ReactNode }) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  return <form action={submit} aria-busy={pending} className="min-w-0 space-y-3">
    <fieldset disabled={pending} className="min-w-0 space-y-3">{children}</fieldset>
    <OperationSubmit pending={pending}>{label}</OperationSubmit>
    {state.status !== "idle" && !pending && <OperationNotice tone={state.status}>{state.message}</OperationNotice>}
  </form>;
}

export function ProgressField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-semibold">{label}{children}</label>;
}

export function ProgressDisclosure({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(current => !current)}
      className="inline-flex min-h-10 items-center gap-2 rounded-md text-sm font-semibold text-sage-deep hover:underline">
      <ChevronDown size={16} className={open ? "rotate-180" : undefined} aria-hidden="true" />{label}
    </button>
    <div id={id} hidden={!open} className="pt-2">{children}</div>
  </div>;
}
