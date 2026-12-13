import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Activity, Building2, CirclePlus, Clock3, Fingerprint, Search, ShieldCheck, UserRoundCheck, UsersRound } from "lucide-react";

import { cancelInvitation, changeGymStatus, issueInvitation, provisionGym } from "@/app/(portal)/platform/actions";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { platformDirectorySearch, platformFieldClass, type PlatformDashboard, type PlatformDirectory, type PlatformGym, type PlatformPermission } from "@/lib/platform/model";
import { CancelInvitationForm, InvitationForm, ProvisionForm, StatusForm } from "./forms";
import { PlatformPeriod } from "./period";

const formatCount = new Intl.NumberFormat("en");
const formatTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const summaryClass = "cursor-pointer rounded-md py-1 text-sm font-bold text-sage-deep underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

function time(value: string) {
  return <time dateTime={value}>{formatTime.format(new Date(value))} UTC</time>;
}

function titleCase(value: string) {
  return value.replaceAll("_", " ").replace(/^./, first => first.toUpperCase());
}

function GymRow({ gym, permissions, directorySearch }: { gym: PlatformGym; permissions: PlatformPermission[]; directorySearch: string }) {
  const onboarding = gym.onboarding === "awaiting_admin";
  const invitation = gym.invitation;
  const canInvite = onboarding && permissions.includes("provision");
  const canChangeStatus = !onboarding && permissions.includes("gym_status");
  return <li className="grid min-w-0 gap-3.5 rounded-xl border border-border bg-surface-raised p-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
    <div className="min-w-0 self-start">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-extrabold tracking-tight [overflow-wrap:anywhere]">
          <Link href={`/platform/gyms/${gym.id}` + directorySearch} prefetch={false} className={summaryClass}>{gym.name}</Link>
        </h3>
        <Badge className="rounded-full" variant={onboarding || gym.status === "suspended" ? "gold" : "sage"}>
          {onboarding ? "Awaiting first Admin" : titleCase(gym.status)}
        </Badge>
      </div>
      <p className="mt-1 text-xs font-semibold text-muted-foreground [overflow-wrap:anywhere]">{gym.slug}</p>
      {gym.created_at?<p className="mt-1 text-xs text-muted-foreground">Registered {time(gym.created_at)}</p>:null}
      <p className="mt-3 flex items-center gap-2 text-sm font-semibold"><UsersRound aria-hidden="true" className="size-4 text-sage-deep" />
        {formatCount.format(gym.memberships)} active membership {gym.memberships === 1 ? "record" : "records"}
      </p>
    </div>
    {canInvite || canChangeStatus ? <div className="min-w-0 rounded-lg bg-background/75 p-3">
      {canInvite ? <>
        {invitation ? <>
          <p className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <Badge className="rounded-full" variant={invitation.state === "pending" ? "sage" : "gold"}>{titleCase(invitation.state)}</Badge>
            <span>{invitation.state === "pending" ? "Expires" : "Expired"} {time(invitation.expires_at)}</span>
          </p>
          <p className="mt-2 text-sm [overflow-wrap:anywhere]">{invitation.email}</p>
          {invitation.state === "pending" ? <div className="mt-2 space-y-2">
            <Link prefetch={false} href={`/platform/join/${invitation.id}`} className={summaryClass}>Open invitation link</Link>
            <details><summary className={summaryClass}>Cancel invitation</summary>
              <CancelInvitationForm action={cancelInvitation.bind(null, gym.id, invitation.id)} />
            </details>
          </div> : null}
        </> : <p className="text-sm font-semibold">No pending invitation</p>}
        {invitation?.state !== "pending" ? <details className="mt-2"><summary className={summaryClass}>Prepare an invitation</summary>
          <InvitationForm action={issueInvitation.bind(null, gym.id, invitation?.id ?? "")} request={randomUUID()}
            id={`invite-${gym.id}`} email={invitation?.email} />
        </details> : null}
      </> : <details>
        <summary className={summaryClass}>{gym.status === "active" ? "Review suspension" : "Review restoration"}</summary>
        <StatusForm enable={gym.status === "suspended"}
          action={changeGymStatus.bind(null, gym.id, gym.updated_at, gym.status === "active" ? "suspended" : "active")} />
      </details>}
    </div> : null}
  </li>;
}

export function PlatformWorkspace({ data, permissions, search, page,filters,identities }: {
  data: PlatformDashboard; permissions: PlatformPermission[]; search: string; page: number; filters:PlatformDirectory; identities:number|null;
}) {
  const { stats } = data;
  const directorySearch = platformDirectorySearch(search, page, filters);
  const pageHref = (number: number) => "/platform" + platformDirectorySearch(search, number, filters);
  const indicators = [
    { label: "Total gyms", value: stats.total, Icon: Building2 },
    { label: "Active gyms", value: stats.active, Icon: ShieldCheck },
    { label: "Suspended gyms", value: stats.suspended, Icon: Fingerprint },
    { label: "Gyms onboarding", value: stats.onboarding, Icon: Clock3 },
    { label: "Registered application identities", value: identities, Icon: UsersRound },
    { label: "Pending invitations", value: stats.pending, Icon: UserRoundCheck },
  ];
  return <>
    {/* // MOTION: The shared header reveals the protected workspace without hiding server-rendered content. */}
    <OperationHeader gym="Platform administration" title="Platform workspace" emblem={<ShieldCheck />}
      detail="Oversee gyms, guide their first administrators through onboarding, and review platform activity."
      actions={<>
        {permissions.includes("identity_directory") && <Button asChild variant="secondary">
          <Link href="/platform/users" prefetch={false}><UsersRound aria-hidden="true" />User directory</Link>
        </Button>}
        {permissions.includes("provision") && <Button asChild variant="secondary"><a href="#provision"><CirclePlus aria-hidden="true" />Prepare a gym</a></Button>}
      </>} />
    {/* // MOTION: The summary cards use the shared enter-view reveal and honor reduced motion. */}
    <OperationReveal className="mt-5">
      <dl className="grid min-w-0 grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-6">
        {indicators.map(({ label, value, Icon }) => <Card key={label} className="min-w-0 space-y-1.5 rounded-xl p-3.5 sm:p-4">
          <Icon aria-hidden="true" className="size-4 text-sage-deep" />
          <dt className="text-xs font-bold text-muted-foreground">{label}</dt>
          <dd className="text-2xl font-extrabold tracking-tight tabular-nums">{value===null?"Unavailable":formatCount.format(value)}</dd>
          {label==="Registered application identities"&&<p className="text-xs text-muted-foreground">Permanent accounts platform-wide, counted once per identity.</p>}
        </Card>)}
      </dl>
    </OperationReveal>
    {data.period?<PlatformPeriod period={data.period} />:null}
    <div className="mt-5 grid min-w-0 content-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card aria-labelledby="platform-directory" className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
        <PanelHeading id="platform-directory" title="Gym directory" icon={<Building2 aria-hidden="true" />}
          detail="Creation dates filter the directory and set the overview period in UTC." />
        <form action="/platform" method="get" className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 basis-44 gap-1.5 text-sm font-bold">Find a gym
            <input type="search" name="q" className={platformFieldClass} defaultValue={search} maxLength={80} placeholder="Name or identifier" />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-bold">Gym status
            <select name="status" className={platformFieldClass} defaultValue={filters.status}>
              <option value="all">All statuses</option><option value="active">Active</option>
              <option value="suspended">Suspended</option><option value="onboarding">Onboarding</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-bold">Created from
            <input name="from" type="date" className={platformFieldClass} defaultValue={filters.from} max={data.period?.today} />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-bold">Created through
            <input name="to" type="date" className={platformFieldClass} defaultValue={filters.to} max={data.period?.today} />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-bold">Sort by
            <select name="sort" className={platformFieldClass} defaultValue={filters.sort}>
              <option value="name">Gym name</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            </select>
          </label>
          <Button type="submit" variant="secondary"><Search aria-hidden="true" />Apply filters</Button>
          {search||filters.from||filters.to||filters.status!=="all"||filters.sort!=="name"?
            <Button asChild variant="ghost"><Link href="/platform" prefetch={false}>Clear</Link></Button>:null}
        </form>
        {data.gyms.length ? <ul className="grid min-w-0 gap-2.5">{data.gyms.slice(0,12).map(gym => <GymRow key={gym.id} gym={gym} permissions={permissions} directorySearch={directorySearch} />)}</ul>
          : <p role="status" className="rounded-lg bg-background/75 p-4 text-sm text-muted-foreground">No gyms match these filters on this page.</p>}
        {page > 1 || data.gyms.length > 12 ? <nav className="flex flex-wrap items-center gap-2" aria-label="Gym directory pages">
          {page > 1 ? <Button asChild variant="secondary"><Link prefetch={false} href={pageHref(page - 1)}>Previous</Link></Button> : null}
          <span className="text-sm font-bold">Page {page}</span>
          {page < 101 && data.gyms.length > 12 ? <Button asChild variant="secondary"><Link prefetch={false} href={pageHref(page + 1)}>Next</Link></Button> : null}
        </nav> : null}
      </Card>
      <div className="grid min-w-0 content-start gap-5">
        {permissions.includes("provision") ? <Card id="provision" className="min-w-0 scroll-mt-4 space-y-4 rounded-2xl p-4 sm:p-5">
          <PanelHeading title="Prepare a gym" detail="Save the gym’s initial settings and prepare its first Admin invitation." icon={<CirclePlus aria-hidden="true" />} />
          <details><summary className={summaryClass}>Open provisioning form</summary>
            <div className="mt-3"><ProvisionForm action={provisionGym} request={randomUUID()} /></div>
          </details>
        </Card> : null}
        {permissions.includes("audit") ? <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
          <PanelHeading title="Platform activity" detail="Recent onboarding, access changes, and security events." icon={<Activity aria-hidden="true" />} />
          {data.activity.length ? <ol className="divide-y divide-border border-y border-border">{data.activity.map(event => <li key={event.id} className="min-w-0 space-y-1 py-3">
            <p className="text-sm font-extrabold">{titleCase(event.action)}</p>
            <p className="text-xs text-muted-foreground">{time(event.occurred_at)}{event.reason_code ? " · " + titleCase(event.reason_code) : ""}</p>
            <details className="text-xs">
              <summary className={summaryClass}>Event identifiers</summary>
              <dl className="space-y-1 [overflow-wrap:anywhere]">
                <div><dt className="inline font-bold">Actor </dt><dd className="inline">{event.actor_id ?? "Trusted database operator"}</dd></div>
                {event.gym_id ? <div><dt className="inline font-bold">Gym </dt><dd className="inline">{event.gym_id}</dd></div> : null}
                {event.target_id ? <div><dt className="inline font-bold">Target </dt><dd className="inline">{event.target_id}</dd></div> : null}
              </dl>
            </details>
          </li>)}</ol> : <p role="status" className="rounded-lg bg-background/75 p-4 text-sm text-muted-foreground">No platform activity yet.</p>}
        </Card> : null}
      </div>
    </div>
  </>;
}
