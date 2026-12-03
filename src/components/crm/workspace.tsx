import { ArrowUpRight, BriefcaseBusiness, CalendarClock, ChartNoAxesCombined, ClipboardCheck, Gift, Search, UserRoundPlus } from "lucide-react";
import Link from "next/link";
import type { z } from "zod";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationPagination } from "@/components/operations/pagination";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { gymPortalHref } from "@/config/portals";
import { codesSchema, crmHref, crmPageSize, followupsSchema, pipelineSchema, programsSchema, referralsSchema,
  referralLabels, referralStates, sourceLabels, stageLabels, stages, type CrmView } from "@/lib/crm/model";
import { readCrm } from "@/lib/crm/read";
import { crmInput, CrmDisclosure, CrmForm, Field } from "./form";
import { bindCrm, CalendarDay, CrmEmpty, inset, LeadFields, panel, PersonMark, StageBadge, TaskControls } from "./shared";

export const views = { pipeline: "Pipeline", followups: "Follow-ups", referrals: "Referrals", programs: "Programs", codes: "Referral codes" };
type Filter = { view: CrmView; search: string; stage: string; page: number };

function viewHref(root: string, filter: Filter, page = 1) {
  const params = new URLSearchParams();
  if (filter.view !== "pipeline") params.set("view", filter.view);
  if (filter.search) params.set("q", filter.search);
  if (filter.stage) params.set("stage", filter.stage);
  if (page > 1) params.set("page", String(page));
  return root + (params.size ? `?${params}` : "");
}

function Filters({ root, filter }: { root: string; filter: Filter }) {
  const options = filter.view === "pipeline" ? stages.map(key => [key, stageLabels[key]])
    : filter.view === "followups" ? [["due", "Due today or overdue"]]
      : filter.view === "referrals" ? referralStates.map(key => [key, referralLabels[key]]) : [];
  const label = filter.view === "codes" ? "Search by code or member" : filter.view === "programs" ? "Search program names" : "Search lead names";
  return <form action={root} method="get" className={`${panel} flex flex-wrap items-end gap-3 space-y-0`} role="search" aria-label="Filter lead workspace">
    {filter.view !== "pipeline" && <input type="hidden" name="view" value={filter.view} />}
    <div className="min-w-[min(100%,12rem)] flex-1"><Field label={label}><input name="q" className={crmInput} type="search" maxLength={100} defaultValue={filter.search} /></Field></div>
    {options.length > 0 && <div className="min-w-[min(100%,11rem)]"><Field label={filter.view === "pipeline" ? "Stage" : "Status"}>
      <select name="stage" defaultValue={filter.stage} className={crmInput}><option value="">All</option>
        {options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select></Field></div>}
    <Button type="submit" variant="secondary"><Search aria-hidden="true" /> Apply filters</Button>
    {(filter.search || filter.stage) && <Button asChild variant="ghost"><Link prefetch={false} href={viewHref(root, { ...filter, search: "", stage: "" })}>Clear</Link></Button>}
  </form>;
}

function Pipeline({ root, gym, value }: { root: string; gym: string; value: z.infer<typeof pipelineSchema> }) {
  const { metrics, staff, data } = value;
  const conversion = metrics.trial_completed === 0 ? "—" : `${Math.round(metrics.trial_converted * 100 / metrics.trial_completed)}%`;
  return <>
    {/* // MOTION: Reveal the pipeline summary together so the figures remain easy to compare. */}
    <OperationReveal><dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {[["Enquiries", metrics.leads, "All recorded leads"], ["Converted", metrics.converted, "Leads with linked members"],
        ["Trial conversion", conversion, `${metrics.trial_converted} of ${metrics.trial_completed} leads with a completed trial`],
        ["Follow-ups due", value.today ? metrics.due : "—", value.today ? "Due today or overdue" : "Configure the gym timezone"]].map(([label, metric, detail]) =>
        <div key={label} className={inset}><dt className="text-xs font-extrabold text-sage-deep sm:text-sm">{label}</dt>
          <dd className="my-1 text-2xl font-extrabold tracking-tight text-foreground tabular-nums sm:text-3xl">{metric}</dd>
          <dd className="text-xs leading-relaxed text-muted-foreground">{detail}</dd></div>)}
    </dl></OperationReveal>
    <CrmDisclosure title="Add a lead"><CrmForm action={bindCrm(gym, "lead_create")} label="Save lead">
      <LeadFields staff={staff} />
      <Field label="Referral code (optional)"><input name="code" className={crmInput} autoComplete="off" maxLength={16} /></Field>
      <Field label="First note (optional)"><textarea name="note" className={crmInput} rows={3} maxLength={2000} /></Field>
    </CrmForm></CrmDisclosure>
    {data.length ? <section className={panel} aria-labelledby="crm-results">
      <PanelHeading id="crm-results" title="Lead pipeline" detail="Open a lead to review its stage, next steps, and history." icon={<ClipboardCheck aria-hidden="true" />} />
      <ul className="divide-y divide-border">{data.slice(0, crmPageSize).map(row => <li key={row.id}>
        <Link href={`${root}/${row.id}`} prefetch={false} aria-label={`Open lead ${row.name}`}
          className="group flex min-w-0 flex-wrap items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-sage-soft/60 motion-reduce:transition-none sm:px-3">
          <PersonMark name={row.name} />
          <div className="min-w-[min(100%,7rem)] flex-1"><p className="font-extrabold [overflow-wrap:anywhere]">{row.name}</p>
            <p className="text-xs text-muted-foreground">{sourceLabels[row.source]} {row.next_due && <>· Follow up <CalendarDay day={row.next_due} /></>}</p></div>
          <StageBadge stage={row.stage} /><ArrowUpRight className="size-4 shrink-0 text-sage-deep" aria-hidden="true" />
        </Link>
      </li>)}</ul>
    </section> : <CrmEmpty title="No leads match this view" detail="Add an enquiry or clear the current filters to see more of the pipeline." />}
  </>;
}

function Followups({ root, gym, value }: { root: string; gym: string; value: z.infer<typeof followupsSchema> }) {
  if (!value.data.length) return <CrmEmpty title="No follow-ups in this queue" detail="Schedule a follow-up from an open lead profile." />;
  return <section className={panel} aria-labelledby="follow-ups">
    <PanelHeading id="follow-ups" title="Follow-up queue" detail={`Earliest due dates appear first${value.timezone ? ` in ${value.timezone}` : ""}.`} icon={<CalendarClock aria-hidden="true" />} />
    <ul className="grid gap-3 lg:grid-cols-2">{value.data.slice(0, crmPageSize).map(task =>
      <li key={task.id} className={inset}><div className="flex flex-wrap justify-between gap-2">
        <Link className="font-extrabold text-sage-deep [overflow-wrap:anywhere] hover:underline" prefetch={false} href={`${root}/${task.lead_id}`}>{task.name}</Link>
        <Badge variant={value.today && task.due_on <= value.today ? "gold" : "neutral"}><CalendarDay day={task.due_on} /></Badge>
      </div><p className="mt-1.5 text-sm [overflow-wrap:anywhere]">{task.summary}</p>
      <p className="mt-1 text-xs text-muted-foreground">{task.staff_name ?? "Unassigned"}</p>
      <TaskControls task={task} lead={{ id: task.lead_id, revision: task.revision }} gym={gym} today={value.today} /></li>)}</ul>
  </section>;
}

function Programs({ gym, rows }: { gym: string; rows: z.infer<typeof programsSchema>["data"] }) {
  return <>
    <CrmDisclosure title="Create a referral program"><CrmForm action={bindCrm(gym, "program_create")} label="Save program">
      <Field label="Program name"><input name="title" className={crmInput} maxLength={100} required /></Field>
    </CrmForm></CrmDisclosure>
    {rows.length ? <ul className="grid gap-3 md:grid-cols-2">{rows.slice(0, crmPageSize).map(program => <li key={program.id} className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-extrabold [overflow-wrap:anywhere]">{program.title}</h2>
        <Badge variant={program.active ? "sage" : "neutral"}>{program.active ? "Active" : "Inactive"}</Badge></div>
      {program.active && <CrmDisclosure title="Issue a member code"><CrmForm action={bindCrm(gym, "code_create")} label="Issue referral code">
        <input type="hidden" name="id" value={program.id} />
        <Field label="Referrer member number"><input name="number" className={crmInput} maxLength={60} required /></Field>
      </CrmForm></CrmDisclosure>}
      <CrmForm compact action={bindCrm(gym, "program_state")} label={program.active ? "Deactivate program" : "Reactivate program"}>
        <input type="hidden" name="id" value={program.id} /><input type="hidden" name="state" value={program.active ? "inactive" : "active"} />
      </CrmForm>
    </li>)}</ul> : <CrmEmpty title="No referral programs found" detail="Create a program before issuing member referral codes." />}
  </>;
}

function Codes({ rows }: { rows: z.infer<typeof codesSchema>["data"] }) {
  if (!rows.length) return <CrmEmpty title="No referral codes found" detail="Open an active program to issue a code to an active member." />;
  return <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rows.slice(0, crmPageSize).map(code => <li className={panel} key={code.id}>
    <div className="flex flex-wrap justify-between gap-2"><p className="text-xs font-extrabold tracking-wide text-sage-deep uppercase">{code.title}</p>
      <Badge variant={code.active ? "sage" : "neutral"}>{code.active ? "Available" : "Unavailable"}</Badge></div>
    <h2 className="font-mono text-base font-bold tracking-wider break-all text-foreground">{code.code}</h2>
    <p className="text-sm [overflow-wrap:anywhere]">{code.full_name} · {code.member_number}</p>
    <p className="text-xs text-muted-foreground">{code.points} recognition {code.points === 1 ? "point" : "points"} earned through this code</p>
  </li>)}</ul>;
}

function Referrals({ root, rows }: { root: string; rows: z.infer<typeof referralsSchema>["data"] }) {
  if (!rows.length) return <CrmEmpty title="No referrals match this view" detail="Apply a valid code to an open lead, then review its eligibility after conversion." />;
  return <section className={panel} aria-labelledby="referral-history">
    <PanelHeading id="referral-history" title="Referral history" detail="Review converted referrals before awarding nonmonetary recognition." icon={<Gift aria-hidden="true" />} />
    <ul className="divide-y divide-border">{rows.slice(0, crmPageSize).map(row => <li key={row.lead_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0"><Link href={`${root}/${row.lead_id}`} prefetch={false} className="font-extrabold text-sage-deep [overflow-wrap:anywhere] hover:underline">{row.name}</Link>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{row.title} · Referred by {row.referrer}</p></div>
      <Badge variant={row.state === "approved" ? "sage" : row.state === "pending" ? "gold" : "neutral"}>{referralLabels[row.state]}{row.points ? ` · ${row.points} point` : ""}</Badge>
    </li>)}</ul>
  </section>;
}

async function Results({ gym, root, supabase, filter }: { gym: string; root: string; supabase: AuthenticatedUser["supabase"]; filter: Filter }) {
  function pageNav(size: number) {
    return <OperationPagination page={filter.page} more={size > crmPageSize} href={page => viewHref(root, filter, page)} />;
  }
  const view = filter.view;
  if (view === "pipeline") {
    const result = await readCrm(supabase, gym, view, pipelineSchema, filter);
    if (result.kind === "ready") return <><Pipeline root={root} gym={gym} value={result.data} />{pageNav(result.data.data.length)}</>;
    return <CrmUnavailable pending={result.kind === "pending"} />;
  }
  if (view === "followups") {
    const result = await readCrm(supabase, gym, view, followupsSchema, filter);
    if (result.kind === "ready") return <><Followups root={root} gym={gym} value={result.data} />{pageNav(result.data.data.length)}</>;
    return <CrmUnavailable pending={result.kind === "pending"} />;
  }
  if (view === "programs") {
    const result = await readCrm(supabase, gym, view, programsSchema, filter);
    if (result.kind === "ready") return <><Programs gym={gym} rows={result.data.data} />{pageNav(result.data.data.length)}</>;
    return <CrmUnavailable pending={result.kind === "pending"} />;
  }
  if (view === "codes") {
    const result = await readCrm(supabase, gym, view, codesSchema, filter);
    if (result.kind === "ready") return <><Codes rows={result.data.data} />{pageNav(result.data.data.length)}</>;
    return <CrmUnavailable pending={result.kind === "pending"} />;
  }
  const result = await readCrm(supabase, gym, view, referralsSchema, filter);
  if (result.kind === "ready") return <><Referrals root={root} rows={result.data.data} />{pageNav(result.data.data.length)}</>;
  return <CrmUnavailable pending={result.kind === "pending"} />;
}

export function CrmUnavailable({ pending }: { pending: boolean }) {
  return <p role="alert" className={panel}>{pending ? "Lead management is awaiting database activation." : "This CRM view is unavailable. Refresh to try again."}</p>;
}

export function CrmWorkspace({ membership, supabase, filter }: {
  membership: GymMembership; supabase: AuthenticatedUser["supabase"]; filter: Filter;
}) {
  const { gymId, gymName } = membership;
  const root = crmHref(gymId);
  return <PortalShell gymId={gymId} operational backHref={gymPortalHref(gymId, "gym_admin")} backLabel="Back to workspace">
    <OperationHeader gym={gymName} title="Leads & referrals" emblem={<BriefcaseBusiness aria-hidden="true" />}
      detail="Track enquiries, run trial visits, and review how leads become members." />
    <div className="mt-5 space-y-5">
      <nav aria-label="CRM views" className="flex flex-wrap gap-2">
        {Object.entries(views).map(([key, label]) => <Button key={key} asChild variant={key === filter.view ? "primary" : "secondary"}>
          <Link href={key === "pipeline" ? root : `${root}?view=${key}`} prefetch={false} aria-current={key === filter.view ? "page" : undefined}>
            {key === "pipeline" && <ChartNoAxesCombined aria-hidden="true" />}{key === "followups" && <CalendarClock aria-hidden="true" />}
            {key === "referrals" && <UserRoundPlus aria-hidden="true" />}{label}
          </Link>
        </Button>)}
      </nav>
      <Filters root={root} filter={filter} />
      <Results gym={gymId} root={root} supabase={supabase} filter={filter} />
    </div>
  </PortalShell>;
}
