"use client";

import { ChevronDown } from "lucide-react";
import { useActionState, useId, useState, type ReactNode } from "react";
import type { saveCrm } from "@/app/(portal)/gyms/[gymId]/admin/leads/actions";
import { OperationNotice, OperationSubmit } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";

export const crmInput = "min-h-11 w-full min-w-0 rounded-lg border border-control-border bg-surface-raised px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";
const fieldNames: Record<string, string> = { start: "Trial time", number: "Member number", code: "Referral code", day: "Due date", staff: "Staff member" };
type BoundAction = (state: Parameters<typeof saveCrm>[3], data: FormData) => ReturnType<typeof saveCrm>;

export function CrmForm({ action, label, children, compact = false }: {
  action: BoundAction; label: string; children?: ReactNode; compact?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  const errors = state.status === "error" ? state.fields ?? [] : [];
  return <form action={submit} aria-busy={pending} className="min-w-0 space-y-2.5">
    {children && <fieldset disabled={pending} className="min-w-0 space-y-3">{children}</fieldset>}
    {compact ? <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Saving…" : label}</Button>
      : <OperationSubmit pending={pending}>{label}</OperationSubmit>}
    {!pending && state.status !== "idle" && <OperationNotice tone={state.status}>{state.message}
      {errors.length ? ` Check ${errors.map(key => fieldNames[key] ?? key.replaceAll("_", " ")).join(", ")}.` : null}
    </OperationNotice>}
  </form>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-bold text-foreground">{label}{children}
    {hint && <span className="text-xs font-medium leading-relaxed text-muted-foreground">{hint}</span>}
  </label>;
}

export function CrmDisclosure({ title, children }: { title: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return <div className="rounded-xl border border-border bg-surface-raised px-3.5 py-2.5 sm:px-4">
    <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(current => !current)}
      className="flex min-h-8 items-center gap-2 rounded-sm py-1 text-left text-sm font-bold text-sage-deep hover:underline">
      <ChevronDown size={16} className={expanded ? "shrink-0 rotate-180" : "shrink-0"} aria-hidden="true" />{title}
    </button>
    <div id={id} hidden={!expanded} className="mt-3 border-t border-border pt-3 pb-2">{children}</div>
  </div>;
}
