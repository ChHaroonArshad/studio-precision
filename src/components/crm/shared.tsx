import { randomUUID } from "node:crypto";
import { ArrowLeft, ArrowRight, Inbox, UserRound } from "lucide-react";
import Link from "next/link";
import { saveCrm } from "@/app/(portal)/gyms/[gymId]/admin/leads/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { sources, sourceLabels, stageLabels, type CrmCommand, type CrmDetail, type CrmTask, type StaffChoice } from "@/lib/crm/model";
import { crmInput, CrmForm, Field } from "./form";

export const panel = "min-w-0 space-y-4 rounded-2xl border border-border bg-surface-raised p-4 shadow-soft sm:p-5";
export const inset = "min-w-0 rounded-xl border border-border bg-surface p-3.5 sm:p-4";

export function bindCrm(gym: string, kind: CrmCommand, lead?: { id: string; revision: number }) {
  return saveCrm.bind(null, gym, kind, { lead: lead?.id ?? null, revision: lead?.revision ?? null, request: randomUUID() });
}

export function StaffSelect({ staff, value, hint }: { staff: StaffChoice[]; value?: string | null; hint?: string }) {
  return <Field label="Staff member" hint={hint}><select name="staff" defaultValue={value ?? ""} className={crmInput}>
    <option value="">Unassigned</option>
    {value && !staff.some(person => person.id === value) && <option value={value} disabled>Previous staff member unavailable</option>}
    {staff.map(person => <option key={person.id} value={person.id}>{person.name} · {person.role === "gym_admin" ? "Gym Admin" : "Trainer"}</option>)}
  </select></Field>;
}

export function LeadFields({ staff, existing }: { staff: StaffChoice[]; existing?: CrmDetail["data"]["lead"] }) {
  return <>
    <Field label="Lead name"><input name="name" className={crmInput} defaultValue={existing?.name} maxLength={120} required /></Field>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Email (optional)"><input name="email" className={crmInput} type="email" defaultValue={existing?.email ?? ""} maxLength={254} /></Field>
      <Field label="Phone (optional)" hint="Use the country code, such as +92."><input name="phone" className={crmInput} type="tel" defaultValue={existing?.phone ?? ""} maxLength={16} /></Field>
      <Field label="Enquiry source"><select name="source" className={crmInput} defaultValue={existing?.source ?? "walk_in"}>
        {sources.map(source => <option value={source} key={source}>{sourceLabels[source]}</option>)}
      </select></Field>
      <StaffSelect staff={staff} value={existing?.staff_id} />
    </div>
    <Field label="Interests (optional)"><textarea name="interests" className={crmInput} defaultValue={existing?.interests ?? ""} maxLength={500} rows={2} /></Field>
  </>;
}

export function StageBadge({ stage }: { stage: keyof typeof stageLabels }) {
  const variant = stage === "converted" || stage === "trial_completed" ? "sage" : stage === "trial_scheduled" ? "gold" : "neutral";
  return <Badge className="rounded-full" variant={variant}>{stageLabels[stage]}</Badge>;
}

export function PersonMark({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase();
  return <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-sage-soft text-xs font-extrabold text-sage-deep">
    {initials || <UserRound size={16} />}
  </span>;
}

export function CalendarDay({ day }: { day: string }) {
  return <time dateTime={day} className="tabular-nums">{formatMembershipDate(day)}</time>;
}

export function CrmEmpty({ title, detail }: { title: string; detail: string }) {
  return <div className={panel}><EmptyState title={title} description={detail} icon={<Inbox className="size-5" aria-hidden="true" />} /></div>;
}

export function TaskControls({ task, lead, gym, today }: {
  task: CrmTask; lead: { id: string; revision: number }; gym: string; today: string | null;
}) {
  if (task.state !== "open") return null;
  return <div className="mt-3 flex flex-wrap items-start gap-2">
    <CrmForm compact action={bindCrm(gym, "task_close", lead)} label="Complete follow-up"><input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="state" value="done" /></CrmForm>
    <CrmForm compact action={bindCrm(gym, "task_close", lead)} label="Cancel follow-up"><input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="state" value="cancelled" /></CrmForm>
    {task.reminded_at ? <Badge variant="sage">Reminder recorded</Badge> : today && task.due_on <= today &&
      <CrmForm compact action={bindCrm(gym, "task_remind", lead)} label="Send in-app reminder"><input type="hidden" name="id" value={task.id} /></CrmForm>}
  </div>;
}

export function CrmPagination({ href, page, more }: { href: (page: number) => string; page: number; more: boolean }) {
  if (!more && page <= 1) return null;
  return <nav aria-label="Result pages" className="flex flex-wrap items-center gap-3">
    {page > 1 && <Button asChild variant="secondary"><Link href={href(page - 1)} prefetch={false}><ArrowLeft aria-hidden="true" /> Previous</Link></Button>}
    <span className="text-sm font-semibold tabular-nums">Page {page}</span>
    {more && page < 1001 && <Button asChild variant="secondary"><Link href={href(page + 1)} prefetch={false}>Next <ArrowRight aria-hidden="true" /></Link></Button>}
  </nav>;
}
