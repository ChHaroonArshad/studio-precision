import { CalendarDays, Ticket } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate, membershipDaysRemaining, termStatus } from "@/lib/memberships/dates";
import type { MemberDashboardData } from "@/lib/memberships/member-dashboard";
import type { MembershipAssignment } from "@/lib/memberships/read";

export function MemberDashboardMemberships({ data, href, page, detail = false }: { data: MemberDashboardData; href: string; page: number; detail?: boolean }) {
  return (
    <section aria-labelledby="membership-heading" className="space-y-4 scroll-mt-20" id="membership" tabIndex={-1}>
      <Card className="p-4 sm:p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-sage-soft text-sage-deep"><Ticket aria-hidden="true" className="size-4" /></span>
          <h2 className="text-lg font-bold tracking-tight" id="membership-heading">Membership overview</h2>
        </div>
        {!detail ? <Link className="mb-4 inline-block rounded-sm text-sm font-bold text-sage-deep underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
          href={href + "/membership"} prefetch={false}>Open membership details</Link> : null}
        {data.kind === "ready" ? <MembershipOverview data={data} /> : (
          <EmptyState className="rounded-md px-4 py-6" icon={<Ticket aria-hidden="true" className="size-4" />}
            title={data.kind === "unlinked" ? "No linked member record" : data.kind === "pending" ? "Membership access pending" : "Membership could not be loaded"}
            description={data.kind === "unlinked" ? "Ask your gym to link your account to your member record."
              : data.kind === "pending" ? "Membership access is awaiting activation for this environment."
                : "Reload the page to try again."} />
        )}
        {data.kind === "unavailable" ? <Button asChild className="mt-3" variant="secondary"><a href={href + "#membership"}>Reload membership</a></Button> : null}
      </Card>
      {data.kind === "ready" ? <MemberHistory data={data} href={href} page={page} /> : null}
      {detail ? <p className="text-sm text-muted-foreground">Contact your gym to arrange a renewal or confirm which benefits your plan includes.</p> : null}
    </section>
  );
}

type Ready = Extract<MemberDashboardData, { kind: "ready" }>;

function MembershipOverview({ data }: { data: Ready }) {
  const { today, featured, next, timezone } = data;
  if (!data.hasTerms) return <EmptyState className="rounded-md px-4 py-6" title="No membership assigned"
    description="Your membership will appear here after your gym adds a term." icon={<Ticket aria-hidden="true" className="size-4" />} />;
  if (!today) return <p className="text-sm leading-relaxed text-muted-foreground">Membership status and days remaining will appear once your gym sets its timezone.</p>;
  if (!featured) return null;

  const status = termStatus(today, featured.starts_on, featured.ends_before, featured.access_state);
  const remaining = status === "Upcoming" ? "From start date" : status === "Cancelled" ? "Access ended" :
    status === "Suspended" ? "Access suspended" : membershipDaysRemaining(today, featured.ends_before);
  return (
    <div className="space-y-4">
      <div data-membership-status={status} className="space-y-4 rounded-lg border border-border bg-surface px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{featured.plan_name}</h3>
          <Badge variant={status === "Active" ? "sage" : status === "Upcoming" ? "gold" : "neutral"}>{status}</Badge>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4 text-sm sm:grid-cols-3 xl:grid-cols-5">
          <TermDates term={featured} />
          <TermPrice term={featured} />
          <div><dt className="text-muted-foreground">Duration</dt><dd className="mt-1 font-semibold">{featured.duration_months} {featured.duration_months === 1 ? "month" : "months"}</dd></div>
          <div><dt className="text-muted-foreground">Days remaining</dt><dd className="type-number mt-1 font-semibold">{remaining}</dd></div>
        </dl>
        <TermBenefits term={featured.id} benefits={data.benefits} />
      </div>
      {next ? (
        <div className="flex items-start gap-2.5 rounded-md bg-sage-soft/70 p-3 text-sm text-sage-deep">
          <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 space-y-2">
            <p className="leading-relaxed [overflow-wrap:anywhere]"><strong>Upcoming renewal</strong><br />{next.plan_name} starts <TermDate date={next.starts_on} /> and expires <TermDate date={next.ends_before} />.</p>
            <TermBenefits term={next.id} benefits={data.benefits} />
          </div>
        </div>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">Dates use {timezone}. The expiry date is the first day outside the term.</p>
    </div>
  );
}

function TermDate({ date }: { date: string }) {
  return <time className="type-number" dateTime={date}>{formatMembershipDate(date)}</time>;
}

function TermDates({ term }: { term: MembershipAssignment }) {
  return <>
    <div><dt className="text-muted-foreground">Starts on</dt><dd className="mt-1 font-semibold"><TermDate date={term.starts_on} /></dd></div>
    <div><dt className="text-muted-foreground">Expires on</dt><dd className="mt-1 font-semibold"><TermDate date={term.ends_before} /></dd></div>
  </>;
}

function TermPrice({ term }: { term: MembershipAssignment }) {
  return <div><dt className="text-muted-foreground">Plan price</dt><dd className="type-number mt-1 font-semibold">{formatPlanPrice(term.price_minor, term.currency, term.currency_minor_digits)}</dd></div>;
}

function TermBenefits({ term, benefits }: { term: string; benefits: Ready["benefits"] }) {
  if (benefits === undefined) return null;
  const items = benefits?.get(term);
  return <div className="space-y-1.5 text-sm">
    <p className="font-bold">Purchased benefits</p>
    {items?.length ? <ul className="list-disc space-y-1 ps-5 text-muted-foreground">
      {items.map((item,index) => <li className="[overflow-wrap:anywhere]" key={index}>{item}</li>)}
    </ul> : <p className="text-muted-foreground">{benefits===null?"Benefits could not be loaded. Try again shortly.":
      items?"No benefits were listed for this term.":"No benefits snapshot is available for this term."}</p>}
  </div>;
}

function MemberHistory({ data, href, page }: { data: Ready; href: string; page: number }) {
  function pageHref(number: number) {
    return href + (number === 1 ? "" : "?membershipPage=" + number) + "#membership-history";
  }

  return (
    <Card className="space-y-4 p-4 sm:p-6">
      <h3 className="scroll-mt-20 text-base font-bold tracking-tight sm:text-lg" id="membership-history" tabIndex={-1}>Membership history</h3>
      {data.history.length ? (
        <ol className="divide-y divide-border">
          {data.history.map((term) => (
            <li className="grid min-w-0 gap-3 py-3 first:pt-0 sm:grid-cols-2 sm:items-start" key={term.id}>
              <div className="min-w-0">
                <h4 className="mb-1 text-sm font-bold [overflow-wrap:anywhere]">{term.plan_name}</h4>
                <Badge variant="neutral">{term.previous_id ? "Renewal" : "Initial term"}</Badge>
                {data.today && term.access_state && term.access_state !== "available" ? <Badge className="ml-1" variant="gold">
                  {termStatus(data.today,term.starts_on,term.ends_before,term.access_state)}
                </Badge> : null}
                {term.access_changed_at && data.timezone ? <p className="mt-1 text-xs text-muted-foreground">
                  Access updated <time dateTime={term.access_changed_at}>{new Intl.DateTimeFormat("en",{dateStyle:"medium",timeZone:data.timezone})
                    .format(new Date(term.access_changed_at))}</time>
                </p> : null}
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3"><TermDates term={term} /><TermPrice term={term} /></dl>
              {data.benefits !== undefined ? <div className="sm:col-span-2"><TermBenefits term={term.id} benefits={data.benefits} /></div> : null}
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-muted-foreground">{page === 1 ? "No membership terms yet." : "No membership terms on this page."}</p>}
      {page > 1 || data.hasNext ? <nav aria-label="Membership history pages" className="flex flex-wrap items-center gap-2">
        {page > 1 ? <Button asChild variant="secondary"><Link href={pageHref(data.history.length ? page - 1 : 1)} prefetch={false}>{data.history.length ? "Newer terms" : "First page"}</Link></Button> : null}
        <span className="type-number text-sm text-muted-foreground">Page {page}</span>
        {data.hasNext ? <Button asChild variant="secondary"><Link href={pageHref(page + 1)} prefetch={false}>Older terms</Link></Button> : null}
      </nav> : null}
    </Card>
  );
}
