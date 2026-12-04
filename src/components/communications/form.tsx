"use client";

import { useActionState, type ReactNode } from "react";
import type { CommunicationState } from "@/app/(portal)/gyms/[gymId]/[portal]/notifications/actions";
import { OperationNotice } from "@/components/operations/form-feedback";
import { Button } from "@/components/ui/button";

export function CommunicationForm({ action, label, children, primary = false, canSubmit = true }: {
  action: (state: CommunicationState, form: FormData) => Promise<CommunicationState>;
  label: string;
  children?: ReactNode;
  primary?: boolean;
  canSubmit?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  return <form action={submit} aria-busy={pending} hidden={!canSubmit && state.status === "idle"} className="min-w-0 space-y-2">
    {children ? <fieldset disabled={pending} className="min-w-0 space-y-4">{children}</fieldset> : null}
    {canSubmit ? <Button size={primary ? "lg" : "default"} variant={primary ? "primary" : "secondary"} disabled={pending} type="submit"
      className="h-auto min-h-10 whitespace-normal text-left">{pending ? "Saving…" : label}</Button> : null}
    {state.status !== "idle" && !pending ? <OperationNotice tone={state.status}>{state.message}</OperationNotice> : null}
  </form>;
}
