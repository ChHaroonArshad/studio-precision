import { CalendarDays, ClipboardList, Gift, History, UserRound, UsersRound } from "lucide-react";
import Link from "next/link";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationPagination } from "@/components/operations/pagination";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { sessionDate, sessionTime } from "@/lib/classes/model";
import { crmHref, crmPageSize, referralLabels, sourceLabels, stageLabels, taskLabels, trialLabels, type CrmDetail } from "@/lib/crm/model";
import { crmInput, CrmDisclosure, CrmForm, Field } from "./form";
import { bindCrm, CalendarDay, inset, LeadFields, panel, StageBadge, StaffSelect, TaskControls } from "./shared";

const events: Record<string, string> = {
  lead_create: "Lead added", lead_edit: "Contact and enquiry details updated", lead_stage: "Lead stage changed", lead_note: "Note recorded",
  task_create: "Follow-up scheduled", task_close: "Follow-up closed", task_remind: "In-app reminder recorded",
  trial_schedule: "Trial scheduled", trial_transition: "Trial status updated", convert: "Lead converted and member linked",
  refer: "Referral attributed", review: "Referral reviewed",
};
const statusNames: Record<string, string> = { ...stageLabels, ...trialLabels, ...taskLabels };
type Details = CrmDetail["data"];

function Contact({ gym, value, open }: { gym: string; value: CrmDetail; open: boolean }) {
  const { lead } = value.data;
  const assigned = value.staff.find(person => person.id === lead.staff_id);
  return <section className={panel} aria-labelledby="lead-contact">
    <PanelHeading id="lead-contact" title="Contact & enquiry" detail="Contact details are visible in this Gym Admin workspace." icon={<UserRound aria-hidden="true" />} />
    <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
      {[["Email", lead.email], ["Phone", lead.phone], ["Enquiry source", sourceLabels[lead.source]],
        ["Assigned to", assigned?.name ?? (lead.staff_id ? "Previous staff member unavailable" : "Unassigned")], ["Interests", lead.interests]].map(([key, value]) =>
        <div key={key} className="min-w-0"><dt className="text-xs font-bold text-muted-foreground">{key}</dt>
          <dd className="mt-0.5 font-semibold whitespace-pre-wrap [overflow-wrap:anywhere]">{value || "Unspecified"}</dd></div>)}
    </dl>
    {open && <CrmDisclosure title="Edit enquiry"><CrmForm action={bindCrm(gym, "lead_edit", lead)} label="Save enquiry details">
      <LeadFields staff={value.staff} existing={lead} />
    </CrmForm></CrmDisclosure>}
    {lead.stage === "new" || lead.stage === "lost" ? <CrmForm compact action={bindCrm(gym, "lead_stage", lead)}
      label={lead.stage === "lost" ? "Reopen as contacted" : "Mark as contacted"}><input type="hidden" name="stage" value="contacted" /></CrmForm> : null}
    {open && lead.stage !== "trial_scheduled" && <CrmDisclosure title="Close as lost"><p className="mb-2 text-sm text-muted-foreground">This closes open follow-ups and keeps the activity history.</p>
      <CrmForm compact action={bindCrm(gym, "lead_stage", lead)} label="Mark lead as lost"><input type="hidden" name="stage" value="lost" /></CrmForm>
    </CrmDisclosure>}
  </section>;
}

function Trials({ gym, value, open }: { gym: string; value: CrmDetail; open: boolean }) {
  const { lead, trials } = value.data;
  return <section className={panel} aria-labelledby="lead-trials">
    <PanelHeading id="lead-trials" title="Trial visits" detail="Trial attendance is recorded separately from membership and billing." icon={<CalendarDays aria-hidden="true" />} />
    {open && lead.stage !== "trial_scheduled" && (value.timezone && value.today ?
      <CrmDisclosure title="Schedule a trial"><CrmForm action={bindCrm(gym, "trial_schedule", lead)} label="Schedule trial visit">
        <Field label="Gym-local date and time" hint={value.timezone}><input name="start" className={crmInput} type="datetime-local" min={`${value.today}T00:00`} required /></Field>
        <Field label="Repeated clock time" hint="Choose an occurrence when a clock change repeats the submitted time.">
          <select name="occurrence" className={crmInput} defaultValue=""><option value="">Use the unique local time</option>
            <option value="earlier">Earlier occurrence</option><option value="later">Later occurrence</option></select>
        </Field>
      </CrmForm></CrmDisclosure> : <p className="text-sm text-muted-foreground">Configure the gym timezone to schedule a trial.</p>)}
    {trials.length > 0 ? <ul className="space-y-2.5">{trials.map(visit => <li className={inset} key={visit.id}>
      <div className="flex flex-wrap items-center justify-between gap-2"><time dateTime={visit.visit_at} className="text-sm font-bold">
        {sessionDate(visit.visit_at, visit.timezone)} · {sessionTime(visit.visit_at, visit.timezone)} <span className="text-xs text-muted-foreground">{visit.timezone}</span>
      </time><Badge variant={visit.status === "completed" ? "sage" : "neutral"}>{trialLabels[visit.status]}</Badge></div>
      {visit.check_in_at && <p className="mt-1 text-sm text-muted-foreground">Checked in at <time dateTime={visit.check_in_at}>{sessionTime(visit.check_in_at, visit.timezone)}</time></p>}
      {open && (visit.status === "scheduled" || visit.status === "checked_in") && <div className="mt-3 flex flex-wrap items-start gap-2">
        {(visit.status === "scheduled" ? [["checked_in", "Check in trial"], ["no_show", "Mark no show"], ["cancelled", "Cancel trial"]]
          : [["completed", "Complete trial"]]).map(([state, label]) => <CrmForm compact key={state} action={bindCrm(gym, "trial_transition", lead)} label={label}>
          <input type="hidden" name="id" value={visit.id} /><input type="hidden" name="state" value={state} />
        </CrmForm>)}
      </div>}
    </li>)}</ul> : <p className="text-sm text-muted-foreground">No trial visits recorded.</p>}
  </section>;
}

function Followups({ gym, value, open }: { gym: string; value: CrmDetail; open: boolean }) {
  const { lead, tasks } = value.data;
  return <section className={panel} aria-labelledby="lead-followups">
    <PanelHeading id="lead-followups" title="Follow-ups" detail="Assign a next step and due date. Reminders stay in the Admin inbox." icon={<ClipboardList aria-hidden="true" />} />
    {open && (value.today ? <CrmDisclosure title="Add a follow-up"><CrmForm action={bindCrm(gym, "task_create", lead)} label="Save follow-up">
      <Field label="Next step"><input name="summary" className={crmInput} maxLength={200} required /></Field>
      <Field label="Due date" hint={value.timezone ?? undefined}><input name="day" type="date" className={crmInput} min={value.today} defaultValue={value.today} required /></Field>
      <StaffSelect staff={value.staff} value={lead.staff_id} />
    </CrmForm></CrmDisclosure> : <p className="text-sm text-muted-foreground">Configure the gym timezone to schedule a follow-up.</p>)}
    {tasks.length ? <ul className="space-y-2.5">{tasks.map(task => <li className={inset} key={task.id}>
      <div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-bold [overflow-wrap:anywhere]">{task.summary}</p>
        <Badge variant={task.state === "done" ? "sage" : "neutral"}>{taskLabels[task.state]}</Badge></div>
      <p className="mt-1 text-xs text-muted-foreground"><CalendarDay day={task.due_on} /> · {task.staff_name ?? "Unassigned"}</p>
      {open && <TaskControls task={task} lead={lead} gym={gym} today={value.today} />}
    </li>)}</ul> : <p className="text-sm text-muted-foreground">No follow-ups recorded.</p>}
  </section>;
}

function Conversion({ gym, data, open }: { gym: string; data: Details; open: boolean }) {
  const { lead, similar_leads, similar_members } = data;
  const root = crmHref(gym);
  return <section className={panel} aria-labelledby="lead-conversion">
    <PanelHeading id="lead-conversion" title="Member conversion" icon={<UsersRound aria-hidden="true" />} />
    {lead.converted_member ? <div className={inset}><p className="font-bold">Linked to {data.converted_number ?? "member profile"}</p>
      <Button className="mt-3" asChild variant="secondary"><Link href={`/gyms/${gym}/admin/members/${lead.converted_member}`} prefetch={false}>Open member profile</Link></Button>
    </div> : <>
      <p className="text-sm leading-relaxed text-muted-foreground">Link an active member or make a walk-in profile. Memberships and payments are handled separately.</p>
      {(similar_leads.length > 0 || similar_members.length > 0) && <div className={inset}>
        <h3 className="text-sm font-extrabold text-gold-deep">Possible matches</h3>
        <p className="mt-1 text-xs text-muted-foreground">Review these records before creating another member.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {similar_leads.map(person => <li key={person.id}><Link href={`${root}/${person.id}`} className="text-sage-deep underline" prefetch={false}>{person.name}</Link> · {stageLabels[person.stage]} lead</li>)}
          {similar_members.map(person => <li key={person.id}><Link href={`/gyms/${gym}/admin/members/${person.id}`} className="text-sage-deep underline" prefetch={false}>{person.full_name}</Link> · {person.member_number} ({person.status})</li>)}
        </ul>
      </div>}
      {open && (lead.stage === "trial_scheduled" ? <p className="text-sm text-muted-foreground">Close the scheduled trial before converting this lead.</p> :
        <CrmDisclosure title="Review member conversion"><CrmForm action={bindCrm(gym, "convert", lead)} label="Confirm member conversion">
          <Field label="How to convert"><select name="mode" className={crmInput} defaultValue="existing"><option value="existing">Link an existing active member</option>
            <option value="walk_in">Create a walk-in member</option></select></Field>
          <Field label="Member number" hint="Enter the existing number or a new unique walk-in number."><input name="number" className={crmInput} maxLength={60} required /></Field>
          {similar_members.length > 0 && <label className="flex items-start gap-2 text-sm"><input name="confirm_name" type="checkbox" value="yes" className="mt-1 size-4 accent-sage-deep" />
            I checked the same-name matches and confirmed the walk-in is a different person.</label>}
        </CrmForm></CrmDisclosure>)}
    </>}
  </section>;
}

function Referral({ gym, data, open }: { gym: string; data: Details; open: boolean }) {
  const { lead, referral } = data;
  return <section className={panel} aria-labelledby="lead-referral">
    <PanelHeading id="lead-referral" title="Referral attribution" detail="One recognition point can be awarded after a manual review." icon={<Gift aria-hidden="true" />} />
    {referral ? <div className={inset}><div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-extrabold [overflow-wrap:anywhere]">{referral.program} · {referral.referrer}</p>
      <Badge variant={referral.state === "approved" ? "sage" : "neutral"}>{referralLabels[referral.state]}</Badge></div>
      <p className="mt-1 text-sm text-muted-foreground"><span className="font-mono">{referral.code}</span>{referral.points ? ` · ${referral.points} recognition point awarded` : ""}</p>
    </div> : <p className="text-sm text-muted-foreground">No referral is recorded for this lead.</p>}
    {open && !referral && <CrmDisclosure title="Apply a referral code"><CrmForm action={bindCrm(gym, "refer", lead)} label="Save attribution">
      <Field label="Referral code"><input name="code" className={crmInput} minLength={16} maxLength={16} required /></Field>
    </CrmForm></CrmDisclosure>}
    {referral?.state === "pending" && <CrmDisclosure title="Review reward eligibility"><CrmForm action={bindCrm(gym, "review", lead)} label="Save referral review">
      <Field label="Decision"><select name="decision" className={crmInput} required defaultValue=""><option value="" disabled>Select a decision</option>
        <option value="approved">Approve one recognition point</option><option value="rejected">Decline the referral</option></select></Field>
      <Field label="Review reason"><textarea name="note" className={crmInput} maxLength={2000} rows={3} required /></Field>
    </CrmForm></CrmDisclosure>}
  </section>;
}

export function LeadDetail({ gym, gymName, value, page }: { gym: string; gymName: string; value: CrmDetail; page: number }) {
  const { lead, activity } = value.data;
  const root = crmHref(gym);
  const open = lead.stage !== "converted" && lead.stage !== "lost";
  return <PortalShell gymId={gym} operational backHref={root} backLabel="Back to leads">
    <OperationHeader gym={gymName} title={lead.name} emblem={<UserRound aria-hidden="true" />} compact
      detail={<span className="flex flex-wrap items-center gap-2"><StageBadge stage={lead.stage} />{sourceLabels[lead.source]} enquiry</span>} />
    {/* // MOTION: Move the profile and next steps into place together, with reduced-motion handling in OperationReveal. */}
    <OperationReveal className="mt-5 grid items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4"><Contact gym={gym} value={value} open={open} /><Trials gym={gym} value={value} open={open} />
        <Followups gym={gym} value={value} open={open} /></div>
      <div className="min-w-0 space-y-4"><Conversion gym={gym} data={value.data} open={open} />
        <Referral gym={gym} data={value.data} open={open} /></div>
    </OperationReveal>
    <section className={`mt-4 ${panel}`} aria-labelledby="lead-history" id="activity">
      <PanelHeading id="lead-history" title="Activity timeline" detail="A record of actions and notes for this lead." icon={<History aria-hidden="true" />} />
      <CrmDisclosure title="Record a note"><CrmForm action={bindCrm(gym, "lead_note", lead)} label="Add note">
        <Field label="Internal note"><textarea name="note" className={crmInput} rows={3} maxLength={2000} required /></Field>
      </CrmForm></CrmDisclosure>
      {activity.length > 0 ? <ol className="border-l border-border-strong pl-4">{activity.slice(0, crmPageSize).map(entry => <li key={entry.id_str} className="relative min-w-0 border-b border-border py-3 last:border-b-0">
        <span aria-hidden="true" className="absolute top-4 -left-[1.275rem] size-2.5 rounded-full bg-sage-deep ring-2 ring-surface" />
        <p className="text-sm font-extrabold">{Object.hasOwn(events, entry.kind) ? events[entry.kind] : "CRM change recorded"}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{entry.actor ?? "Gym staff"} · <time dateTime={entry.occurred_at}>{sessionDate(entry.occurred_at, value.timezone ?? "UTC")} · {sessionTime(entry.occurred_at, value.timezone ?? "UTC")}</time></p>
        {entry.note && <p className="mt-1.5 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{
          ["lead_stage", "trial_transition", "task_close"].includes(entry.kind) && Object.hasOwn(statusNames, entry.note) ? statusNames[entry.note] : entry.note}</p>}
      </li>)}</ol> : <p className="text-sm text-muted-foreground">No activity on this page.</p>}
      <OperationPagination page={page} more={activity.length > crmPageSize} href={number => `${root}/${lead.id}${number > 1 ? `?page=${number}` : ""}#activity`} />
    </section>
  </PortalShell>;
}
