"use client";

import { useActionState, useState, type ReactNode } from "react";

import { AuthFormNotice } from "@/components/auth/auth-form-notice";
import { FormField } from "@/components/auth/form-field";
import { Button } from "@/components/ui/button";
import type { Announcement, AnnouncementGroup, AnnouncementState } from "@/lib/communications/announcements";

type Action = (state: AnnouncementState, form: FormData) => Promise<AnnouncementState>;
const input = "w-full min-h-11 rounded-md border border-control-border bg-surface-raised p-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

function Feedback({ state }: { state: AnnouncementState }) {
  return <AuthFormNotice error={state.status === "error"} message={state.message} />;
}

export function AnnouncementForm({ action, row, today, plans,groups = [] }: {
  action: Action; row?: Announcement; today: string; plans: { id: string; name: string }[] | null; groups?:Pick<AnnouncementGroup,"id"|"name">[];
}) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  const [audience, setAudience] = useState(row?.audience ?? "all");
  const [title, setTitle] = useState(row?.title ?? "");
  const [message, setMessage] = useState(row?.message ?? "");
  const [starts, setStarts] = useState(row?.publish_on ?? today);
  const [expires, setExpires] = useState(row?.expires_on ?? "");
  const [plan, setPlan] = useState(row?.plan_id ?? "");
  const [numbers, setNumbers] = useState(row?.member_numbers?.join("\n") ?? "");
  const [group,setGroup]=useState("");
  const planOptions = plans ?? [];
  const existingPlan = row?.plan_id && !planOptions.some(option => option.id === row.plan_id) ? row.plan_id : null;
  const id = (name: string) => `announcement-${row?.id ?? "new"}-${name}`;
  const error = (name: keyof NonNullable<AnnouncementState["errors"]>) => state.errors?.[name]?.[0];
  function field(name: keyof NonNullable<AnnouncementState["errors"]>, label: string, control: ReactNode) {
    return <div><label className="mb-2 block text-sm font-bold" htmlFor={id(name)}>{label}</label>{control}
      {error(name) && <p role="alert" id={id(name)+"-error"} className="mt-1 text-sm text-danger">{error(name)}</p>}</div>;
  }
  const attrs = (name: keyof NonNullable<AnnouncementState["errors"]>) => ({
    id: id(name), name, "aria-invalid": Boolean(error(name)), "aria-describedby": error(name) ? id(name)+"-error" : undefined, className: input,
  });
  return <form action={submit} className="mt-4 space-y-4" aria-busy={pending}>
    <fieldset disabled={pending} className="space-y-4">
      <FormField id={id("title")} label="Title" name="title" value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required error={error("title")} />
      {field("message", "Message", <textarea {...attrs("message")} value={message} onChange={event => setMessage(event.target.value)} rows={4} maxLength={2000} required />)}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={id("starts")} label="Publication date" name="starts" type="date" min={today} value={starts} onChange={event => setStarts(event.target.value)} required error={error("starts")} />
        <FormField id={id("expires")} label="Expiry date (exclusive)" name="expires" type="date" min={starts} value={expires} onChange={event => setExpires(event.target.value)} required error={error("expires")} />
      </div>
      {field("audience", "Audience", <select {...attrs("audience")} value={audience} onChange={event => {
        const value = event.target.value;
        if (value === "all" || value === "plan" || value === "selected") setAudience(value);
      }}>
        <option value="all">All eligible members</option>
        <option value="plan" disabled={!planOptions.length && !existingPlan}>Members on a plan</option>
        <option value="selected">Selected members</option>
      </select>)}
      {plans === null && <p className="text-sm text-muted-foreground" role="status">The plan list is unavailable. You can still target all eligible members or selected members.</p>}
      {audience === "plan" && field("plan", "Membership plan", <select {...attrs("plan")} value={plan} onChange={event => setPlan(event.target.value)} required>
        <option value="">Choose a plan</option>{existingPlan && <option value={existingPlan}>Previously selected plan</option>}
        {planOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>)}
      {audience==="selected" && groups.length ? <label className="grid gap-2 text-sm font-bold">Saved audience group
        <select className={input} name="group" value={group} onChange={event=>setGroup(event.target.value)}>
          <option value="">Enter member numbers directly</option>{groups.map(option=><option value={option.id} key={option.id}>{option.name}</option>)}
        </select>
      </label> : null}
      {audience === "selected" && !group && field("numbers", "Member numbers (one per line, up to 50)", <textarea {...attrs("numbers")} value={numbers} onChange={event => setNumbers(event.target.value)} maxLength={3050} rows={4} required />)}
      {audience === "selected" && group ? <p className="text-sm text-muted-foreground">Saving copies the active member numbers into this draft.</p> : null}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save draft"}</Button>
    </fieldset>
    <Feedback state={state} />
  </form>;
}

export function AnnouncementGroupForm({action,group}:{action:Action;group?:AnnouncementGroup}) {
  const [state,submit,pending]=useActionState(action,{status:"idle"});
  const [name,setName]=useState(group?.name??"");
  const [numbers,setNumbers]=useState(group?.numbers.join("\n")??"");
  return <form action={submit} aria-busy={pending} className="mt-3 space-y-3">
    <FormField id={`group-name-${group?.id??"new"}`} name="name" label="Group name" value={name} maxLength={100} required
      onChange={event=>setName(event.target.value)} disabled={pending} />
    <label className="grid gap-2 text-sm font-bold">Member numbers, one per line
      <textarea className={input} name="numbers" value={numbers} onChange={event=>setNumbers(event.target.value)}
        maxLength={3050} rows={3} required disabled={pending} />
    </label>
    <div className="flex flex-wrap gap-2">
      <Button disabled={pending} type="submit" name="intent" value="save">{pending?"Working…":"Save group"}</Button>
      {group ? <Button disabled={pending} type="submit" name="intent" value="archive" variant="secondary" formNoValidate>Archive group</Button> : null}
    </div>
    <Feedback state={state} />
  </form>;
}

export function AnnouncementConfirmation({ action, label, detail }: { action: Action; label: string; detail: string }) {
  const [state, submit, pending] = useActionState(action, { status: "idle" });
  return <form action={submit} className="mt-3 space-y-3 rounded-lg border border-border p-3" aria-busy={pending}>
    <p className="text-sm text-muted-foreground">{detail}</p>
    <label className="flex items-center gap-2 text-sm font-bold"><input name="confirm" type="checkbox" value="yes" required disabled={pending} />Confirm {label.toLowerCase()}</label>
    <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Working…" : label}</Button>
    <Feedback state={state} />
  </form>;
}
