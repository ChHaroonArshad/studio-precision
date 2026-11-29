import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { gymSettingsHref } from "@/lib/gyms/settings";
import type { readMemberProfile } from "@/lib/members/profile";
import { membershipPlansHref, formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate } from "@/lib/memberships/dates";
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
    <dl className="grid gap-3 text-sm min-[420px]:grid-cols-2 sm:grid-cols-4">
      <div><dt className="text-muted-foreground">Starts on</dt><dd className="mt-1 font-semibold"><DateText date={term.starts_on} /></dd></div>
      <div><dt className="text-muted-foreground">Expires on</dt><dd className="mt-1 font-semibold"><DateText date={term.ends_before} /></dd></div>
      <div><dt className="text-muted-foreground">Duration</dt><dd className="mt-1 font-semibold">{term.duration_months} {term.duration_months === 1 ? "month" : "months"}</dd></div>
      <div><dt className="text-muted-foreground">Plan price</dt><dd className="mt-1 break-words font-semibold tabular-nums">{formatPlanPrice(term.price_minor, term.currency, term.currency_minor_digits)}</dd></div>
    </dl>
  );
}

export function MembershipTimelineLoading() {
  return (
    <Card aria-busy="true" className="mt-6 space-y-4 p-5 sm:p-6">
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
    <Card className="mt-6 space-y-2 p-5 sm:p-6" id="memberships">
      <h2 className="type-section-title">Memberships</h2>
      <p className="text-sm text-muted-foreground" role="status">{timeline.kind === "pending"
        ? "Memberships are pending database activation for this environment."
        : "Memberships could not be loaded. Reload the profile to try again."}</p>
      {timeline.kind === "unavailable" ? <Button asChild variant="secondary"><a href={profileHref + "#memberships"}>Reload profile</a></Button> : null}
    </Card>
  );

  const { timezone, today, latest, current, history, hasNext } = timeline;
  const manageHref = queryUrl(profileHref, "membership", "manage");
  const canManage = active && timezone && today;
  const options = editing && canManage ? await readAssignmentPlanOptions(supabase, membership.gymId) : null;
  const actionLabel = latest ? "Renew membership" : "Assign membership";

  return (
    <section aria-labelledby="memberships" className="mt-6 space-y-4">
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="type-section-title scroll-mt-4" id="memberships">Memberships</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {timezone ? `Calendar dates in ${timezone}. Expiry is the first day outside a term.` : "Set your gym timezone to show current membership status."}
            </p>
          </div>
          {canManage && !editing ? <Button asChild>
            <Link href={manageHref + "#membership-editor"} prefetch={false}>{actionLabel}</Link>
          </Button> : null}
          {active && !timezone ? <Button asChild variant="secondary"><Link href={gymSettingsHref(membership.gymId)} prefetch={false}>Open Gym Settings</Link></Button> : null}
        </div>
        {current ? (
          <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="break-words text-base font-semibold">{current.plan_name}</h3>
              <Badge variant="sage">Current membership</Badge>
            </div>
            <TermDetails term={current} />
          </div>
        ) : today ? <p className="rounded-lg border border-border bg-surface p-4 text-sm font-semibold">No current membership.</p> : null}
        {today && latest && latest.starts_on > today ? <p className="text-sm text-muted-foreground">
          Latest scheduled term starts <DateText date={latest.starts_on} />.
        </p> : null}
        {!active ? <p className="text-sm text-muted-foreground">Archived members can only view their membership history.</p> : null}
      </Card>

      {editing && active && timezone && today ? (
        <Card className="scroll-mt-4 space-y-4 p-5 sm:p-6" id="membership-editor" tabIndex={-1}>
          <h3 className="text-lg font-semibold">{actionLabel}</h3>
          {options?.length ? <AssignmentForm action={appendMembership.bind(null, membership.gymId, member.id, latest?.id ?? null)}
            plans={options} today={today} earliest={latest?.ends_before ?? null} timezone={timezone}
            permalink={manageHref} profileHref={profileHref} />
            : options ? <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Activate a plan to assign a new term.</p>
              <Button asChild variant="secondary"><Link href={membershipPlansHref(membership.gymId)} prefetch={false}>Open Membership Plans</Link></Button>
            </div> : <p className="text-sm text-muted-foreground" role="status">Active plans could not be loaded. Reload to try again.</p>}
        </Card>
      ) : null}

      <Card className="space-y-4 p-5 sm:p-6">
        <h3 className="scroll-mt-4 text-lg font-semibold" id="membership-history">Membership history</h3>
        {history.length ? (
          <ol className="divide-y divide-border">
            {history.map((term) => (
              <li className="space-y-3 py-4 first:pt-0 last:pb-0" key={term.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h4 className="break-words font-semibold">{term.plan_name}</h4>
                  <Badge variant="neutral">{term.previous_id ? "Renewal" : "Initial term"}</Badge>
                </div>
                <TermDetails term={term} />
              </li>
            ))}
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
    </section>
  );
}
