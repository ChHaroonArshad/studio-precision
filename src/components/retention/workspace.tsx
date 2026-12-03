import { Activity, ArrowUpRight, CalendarDays, ChartNoAxesCombined, ClipboardCheck, UsersRound } from "lucide-react";
import Link from "next/link";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationPagination } from "@/components/operations/pagination";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { classEvidence, leadEvidence, peopleEvidence, retentionHref, retentionPageSize, retentionSignals, trainerEvidence,
  type RetentionFilter, type RetentionView } from "@/lib/retention/model";
import { readRetention } from "@/lib/retention/read";
import { ClassEvidence, LeadEvidence, PeopleEvidence, signalLabels, TrainerEvidence } from "./evidence";

const views = { people: ["Member follow-up", UsersRound], classes: ["Class demand", CalendarDays], trainers: ["Trainer workload", Activity], leads: ["Lead trends", ClipboardCheck] } as const;
const control = "min-h-11 w-full min-w-0 rounded-lg border border-control-border bg-surface-raised px-3 text-base sm:text-sm";
export type RetentionQuery = { view: RetentionView; signal: RetentionFilter; page: number; search: string };
type Request = { query: RetentionQuery; gym: string; supabase: AuthenticatedUser["supabase"] };

function filtersHref(gym: string, query: RetentionQuery, page: number) {
  const params = new URLSearchParams();
  if (query.view !== "people") params.set("view", query.view);
  if (query.view === "people" && query.signal !== "attention") params.set("signal", query.signal);
  if (query.view === "people" && query.search) params.set("q", query.search);
  if (page > 1) params.set("page", String(page));
  return retentionHref(gym) + (params.size ? `?${params}` : "");
}

function shifted(date: string, offset: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return formatMembershipDate(value.toISOString().slice(0, 10));
}

function Windows({ view, today, timezone }: { view: RetentionView; today: string; timezone: string }) {
  const period = view === "trainers" ? `Upcoming classes through ${shifted(today, 6)}`
    : `Recent window ${shifted(today, -28)} – ${shifted(today, -1)}`;
  return <Card className="space-y-2 rounded-2xl p-4 sm:p-5">
    <PanelHeading title={period} icon={<ChartNoAxesCombined aria-hidden="true" />} />
    <p className="text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{timezone} · {view === "people"
      ? `Previous window ${shifted(today, -56)} – ${shifted(today, -29)}. Class bookings show reservations. Workout figures reflect recorded completion for assignments scheduled in the recent window.`
      : view === "classes" ? "Non-cancelled classes that ended during the window and their retained reservations. Billing and check-ins are separate."
        : view === "trainers" ? "Current primary assignments for active members, plus scheduled classes from now through the end of the seven-day gym-local window."
          : "Four consecutive seven-day periods ending yesterday. Counts use the dates enquiries and conversions were recorded."}</p>
  </Card>;
}

function Empty({ title, detail }: { title: string; detail: string }) {
  return <Card className="rounded-2xl p-4 sm:p-5"><PanelHeading title={title} detail={detail} icon={<ClipboardCheck aria-hidden="true" />} /></Card>;
}

function Unavailable({ gym, kind }: { gym: string; kind: "settings_required" | "limited" | "pending" | "unavailable" }) {
  const titles = {
    settings_required: "Gym timezone required", limited: "Insights temporarily paused",
    pending: "Retention insights are awaiting database activation", unavailable: "Retention insights are unavailable",
  };
  return <Card className="space-y-3 rounded-2xl p-5" role="status">
    <p className="font-bold">{titles[kind]}</p>
    {kind === "settings_required" ? <Button asChild variant="secondary"><Link href={gymSettingsHref(gym)} prefetch={false}>Open gym settings <ArrowUpRight aria-hidden="true" /></Link></Button>
      : kind === "limited" ? <p className="text-sm text-muted-foreground">Wait until the next minute before requesting another report.</p>
        : kind === "unavailable" && <p className="text-sm text-muted-foreground">Refresh the page to try again.</p>}
  </Card>;
}

async function Results({ query, gym, supabase }: Request) {
  const { view, page } = query;
  const pagination = (count: number) => <OperationPagination page={page} more={count > retentionPageSize} href={number => filtersHref(gym, query, number)} />;
  if (view === "people") {
    const report = await readRetention(supabase, gym, view, peopleEvidence, query);
    if (report.kind !== "ready") return <Unavailable gym={gym} kind={report.kind} />;
    return <><Windows view={view} today={report.today} timezone={report.timezone} />
      {report.rows.length ? <PeopleEvidence gym={gym} rows={report.rows.slice(0, retentionPageSize)} />
        : <Empty title="No members match this view" detail="Choose All active members or clear the search to review other recorded activity." />}
      {pagination(report.rows.length)}</>;
  }
  if (view === "classes") {
    const report = await readRetention(supabase, gym, view, classEvidence, query);
    if (report.kind !== "ready") return <Unavailable gym={gym} kind={report.kind} />;
    return <><Windows view={view} today={report.today} timezone={report.timezone} />
      {report.rows.length ? <ClassEvidence gym={gym} rows={report.rows.slice(0, retentionPageSize)} />
        : <Empty title="No completed class sessions on this page" detail="Class demand appears after scheduled sessions have ended in the reporting window." />}
      {pagination(report.rows.length)}</>;
  }
  if (view === "trainers") {
    const report = await readRetention(supabase, gym, view, trainerEvidence, query);
    if (report.kind !== "ready") return <Unavailable gym={gym} kind={report.kind} />;
    return <><Windows view={view} today={report.today} timezone={report.timezone} />
      {report.rows.length ? <TrainerEvidence gym={gym} rows={report.rows.slice(0, retentionPageSize)} />
        : <Empty title="No active trainers on this page" detail="Current work appears when Trainer access and active assignments are available." />}
      {pagination(report.rows.length)}</>;
  }
  const report = await readRetention(supabase, gym, view, leadEvidence, query);
  if (report.kind !== "ready") return <Unavailable gym={gym} kind={report.kind} />;
  return <><Windows view={view} today={report.today} timezone={report.timezone} /><LeadEvidence gym={gym} rows={report.rows} /></>;
}

export function RetentionWorkspace({ membership, query, supabase }: Omit<Request, "gym"> & { membership: GymMembership }) {
  const { gymId: gym, gymName } = membership;
  return <PortalShell gymId={gym} operational backHref={gymPortalHref(gym, "gym_admin")} backLabel="Back to workspace">
    <OperationHeader gym={gymName} title="Retention insights" emblem={<Activity aria-hidden="true" />}
      detail="Review recorded activity and decide where a conversation or schedule change might help." />
    <div className="mt-5 space-y-5">
      <nav aria-label="Retention views" className="flex flex-wrap gap-2">
        {Object.entries(views).map(([view, [label, Icon]]) => <Button key={view} asChild variant={view === query.view ? "primary" : "secondary"}>
          <Link prefetch={false} href={view === "people" ? retentionHref(gym) : `${retentionHref(gym)}?view=${view}`} aria-current={view === query.view ? "page" : undefined}>
            <Icon aria-hidden="true" />{label}</Link>
        </Button>)}
      </nav>
      {query.view === "people" && <form action={retentionHref(gym)} method="get" aria-label="Filter member evidence" role="search"
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface-raised p-4 shadow-soft">
        <label className="grid min-w-[min(100%,12rem)] flex-1 gap-1.5 text-sm font-bold">Search by name or member number
          <input name="q" type="search" className={control} maxLength={100} defaultValue={query.search} /></label>
        <label className="grid min-w-[min(100%,10rem)] gap-1.5 text-sm font-bold">Evidence to review
          <select name="signal" className={control} defaultValue={query.signal}>
            <option value="attention">Operational follow-ups</option><option value="all">All active members</option>
            {retentionSignals.map(signal => <option key={signal} value={signal}>{signalLabels[signal]}</option>)}
          </select></label>
        <Button type="submit" variant="secondary">Apply filters</Button>
      </form>}
      <Results query={query} gym={gym} supabase={supabase} />
    </div>
  </PortalShell>;
}
