import Link from "next/link";
import { CalendarClock, History, Ticket, TicketPlus } from "lucide-react";

import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { gymSettingsHref } from "@/lib/gyms/settings";
import type { readMemberProfile } from "@/lib/members/profile";
import { membershipPlansHref, formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate, termStatus } from "@/lib/memberships/dates";
import { readAssignmentPlanOptions, readMembershipTimeline, type MembershipAssignment } from "@/lib/memberships/read";
import { appendMembership } from "@/app/(portal)/gyms/[gymId]/admin/members/[memberId]/membership-actions";

import { AssignmentForm } from "./assignment-form";

type Profile = Extract<Awaited<ReturnType<typeof readMemberProfile>>, { kind: "ready" }>;

function queryUrl(href: string, key: string, value: string | number) {
  return href + (href.includes("?") ? "&" : "?") + key + "=" + value;
}

function DateText({ date }: { date: string }) {
  return <time className="tabular-nums" dateTime={date}>{formatMembershipDate(date)}</time>;
}

function TermDetails({ term }: { term: MembershipAssignment }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-3.5 border-t border-border/80 pt-3 text-xs font-semibold text-muted-foreground min-[630px]:grid-cols-[repeat(4,minmax(0,1fr))]">
      <div><dt>Starts on</dt><dd className="mt-1.5 text-sm font-bold text-foreground"><DateText date={term.starts_on} /></dd></div>
      <div><dt>Expires on</dt><dd className="mt-1.5 text-sm font-extrabold text-sage-deep"><DateText date={term.ends_before} /></dd></div>
      <div><dt>Duration</dt><dd className="type-number mt-1.5 text-sm font-bold text-foreground">{term.duration_months} {term.duration_months === 1 ? "month" : "months"}</dd></div>
      <div><dt>Stored plan price</dt><dd className="type-number mt-1.5 text-sm font-bold text-foreground [overflow-wrap:anywhere]">{formatPlanPrice(term.price_minor, term.currency, term.currency_minor_digits)}</dd></div>
    </dl>
  );
}

export function MembershipTimelineLoading() {
  return (
    <Card aria-busy="true" className="space-y-4 rounded-2xl p-5 sm:p-6">
      <p className="text-sm font-semibold text-muted-foreground" role="status">Loading memberships…</p>
      <Skeleton className="h-20 motion-reduce:animate-none" />
    </Card>
  );
}

export async function MembershipTimeline({ profile, profileHref, editing, page }: {
  profile: Profile;
  profileHref: string;
  editing: boolean;
  page: number;
}) {
  const { membership, member, supabase } = profile;
  const active = member.status === "active";
  const timeline = await readMembershipTimeline(supabase, membership.gymId, member.id, page);
  if (timeline.kind !== "ready") return (
    <Card className="space-y-2 rounded-2xl p-5 sm:p-6" id="memberships">
      <h2 className="type-section-title">Memberships</h2>
      <p className="text-sm text-muted-foreground" role="status">{timeline.kind === "pending"
        ? "Memberships are pending database activation for this environment."
        : "Memberships could not be loaded. Reload the profile to try again."}</p>
      {timeline.kind === "unavailable" ? <Button asChild variant="secondary"><a href={profileHref + "#memberships"}>Reload profile</a></Button> : null}
    </Card>
  );

  const { timezone, today, latest, current, history, hasNext } = timeline;
  const currentStatus=current&&today?termStatus(today,current.starts_on,current.ends_before,current.access_state):null;
  const manageHref = queryUrl(profileHref, "membership", "manage");
  const canManage = active && timezone && today;
  const options = editing && canManage ? await readAssignmentPlanOptions(supabase, membership.gymId) : null;
  const actionLabel = latest ? "Renew membership" : "Assign membership";

  return (
    <section aria-labelledby="memberships" className="min-w-0 space-y-5">
      <OperationReveal delay={0.11}>
      <Card className="space-y-4 rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PanelHeading title="Memberships" id="memberships" icon={<Ticket aria-hidden="true" />}
            detail={timezone ? `Calendar dates in ${timezone}. Expiry is the first day outside a term.` : "Set your gym timezone to show current membership status."} />
          {canManage && !editing ? <Button asChild>
              <Link href={manageHref + "#membership-editor"} prefetch={false}><TicketPlus aria-hidden="true" />{actionLabel}</Link>
          </Button> : null}
          {active && !timezone ? <Button asChild variant="secondary"><Link href={gymSettingsHref(membership.gymId)} prefetch={false}>Open Gym Settings</Link></Button> : null}
        </div>
        {current ? (
          <div className="space-y-4 rounded-xl border border-sage/25 bg-[#edf1e8] p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="break-words text-xl leading-tight font-extrabold tracking-tight">{current.plan_name}</h3>
              <Badge className="rounded-full bg-surface-raised" variant={currentStatus === "Active" ? "sage" : "gold"}>
                {currentStatus === "Active" ? "Current membership" : currentStatus}
              </Badge>
            </div>
            <TermDetails term={current} />
          </div>
        ) : today ? <p className="rounded-lg border border-border bg-surface p-4 text-sm font-semibold">No current membership.</p> : null}
        {today && latest && termStatus(today,latest.starts_on,latest.ends_before,latest.access_state) === "Upcoming" ? <p className="flex items-start gap-2 rounded-lg border border-gold/20 bg-gold-soft/45 px-3 py-2.5 text-sm text-gold-deep">
          <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><span>Latest scheduled term starts <DateText date={latest.starts_on} />.</span>
        </p> : null}
        {!active ? <p className="text-sm text-muted-foreground">Archived members can only view their membership history.</p> : null}
      </Card>
      </OperationReveal>

      {editing && active && timezone && today ? (
        <OperationReveal delay={0.055}>
        <Card className="scroll-mt-4 space-y-4 rounded-2xl border-gold/40 p-4 sm:p-6" id="membership-editor" tabIndex={-1}>
          <PanelHeading title={actionLabel} icon={<TicketPlus aria-hidden="true" />} />
          {options?.length ? <AssignmentForm action={appendMembership.bind(null, membership.gymId, member.id, latest?.id ?? null)}
            plans={options} today={today} earliest={latest?.ends_before ?? null} timezone={timezone}
            permalink={manageHref} profileHref={profileHref} />
            : options ? <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Activate a plan to assign a new term.</p>
              <Button asChild variant="secondary"><Link href={membershipPlansHref(membership.gymId)} prefetch={false}>Open Membership Plans</Link></Button>
            </div> : <p className="text-sm text-muted-foreground" role="status">Active plans could not be loaded. Reload to try again.</p>}
        </Card>
        </OperationReveal>
      ) : null}

      <OperationReveal delay={0.055} key={page}>
      <Card className="space-y-4 rounded-2xl p-4 sm:p-6">
        <div className="scroll-mt-4" id="membership-history" tabIndex={-1}>
          <PanelHeading title="Membership history" icon={<History aria-hidden="true" />} />
        </div>
        {history.length ? (
          <ol className="ml-1.5 space-y-3 border-l border-sage/35 pl-4 sm:pl-5">
            {history.map((term) => {
              const status = today ? termStatus(today, term.starts_on, term.ends_before, term.access_state) : null;
              const currentTerm = status === "Active";
              const upcoming = status === "Upcoming";
              return (
                <li className={`relative space-y-3 rounded-xl border p-3.5 sm:p-4 ${currentTerm ? "border-sage/35 bg-sage-soft/45" : upcoming ? "border-gold/30 bg-[#fbf7eb]" : "border-border bg-[#faf8f2]"}`} key={term.id}>
                  <span aria-hidden="true" className={`absolute top-6 -left-[1.4rem] size-2.5 rounded-full border-2 border-surface-raised ring-1 ring-sage/55 sm:-left-[1.65rem] ${currentTerm ? "bg-sage-deep" : upcoming ? "bg-gold" : "bg-border-strong"}`} />
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold [overflow-wrap:anywhere]">{term.plan_name}</h3>
                      <p className="mt-0.5 text-xs font-semibold text-muted-foreground">{term.previous_id ? "Renewal" : "Initial term"}</p>
                    </div>
                    {status ? <Badge className="rounded-full" variant={currentTerm ? "sage" : upcoming ? "gold" : "neutral"}>{currentTerm ? "Current" : status}</Badge> : null}
                  </div>
                  <TermDetails term={term} />
                  {term.access_revision!==undefined?<Link className="inline-block rounded-sm text-xs font-bold text-sage-deep underline focus-visible:outline-2"
                    href={`/gyms/${membership.gymId}/admin/memberships/${term.id}`} prefetch={false}>View term and access history</Link>:null}
                </li>
              );
            })}
          </ol>
        ) : <p className="text-sm text-muted-foreground">{page === 1 ? "No membership terms yet." : "No membership terms on this page."}</p>}
        {page > 1 || hasNext ? <nav aria-label="Membership history pages" className="flex flex-wrap items-center gap-2">
          {page > 1 ? <Button asChild variant="secondary"><Link href={queryUrl(profileHref, "membershipPage", history.length ? page - 1 : 1) + "#membership-history"} prefetch={false}>
            {history.length ? "Newer terms" : "First page"}
          </Link></Button> : null}
          <span className="text-sm text-muted-foreground">Page {page}</span>
          {hasNext ? <Button asChild variant="secondary"><Link href={queryUrl(profileHref, "membershipPage", page + 1) + "#membership-history"} prefetch={false}>Older terms</Link></Button> : null}
        </nav> : null}
      </Card>
      </OperationReveal>
    </section>
  );
}
