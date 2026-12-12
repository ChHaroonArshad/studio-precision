import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { FormField } from "@/components/auth/form-field";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref } from "@/config/portals";
import { readAttendanceClock } from "@/lib/attendance/read";
import { requireGymRole } from "@/lib/auth/gym-access";
import { billingHref } from "@/lib/billing/model";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { memberProfileHref, memberSearchLimit, parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { formatMembershipDate, isCalendarDate, termStatus } from "@/lib/memberships/dates";
import { membershipHistoryPage, readEnhancedMembershipRegister, readMembershipRegister, type RegisterFilters, type RegisterStatus } from "@/lib/memberships/read";
import { membershipRegisterSearch } from "@/lib/memberships/register-navigation";

export const metadata: Metadata = { title: "Membership register", robots: { index: false } };
type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<DirectorySearchParams> };

async function Register({ params, searchParams }: Props) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const { gymId: gym, gymName } = access.membership;
  const base = gymPortalHref(gym, "gym_admin") + "/memberships";
  const status: RegisterStatus = query.status === "current" || query.status === "upcoming" || query.status === "expired"
    || query.status === "suspended" || query.status === "cancelled" ? query.status : "all";
  const { search } = parseDirectoryFilters(query);
  const page = Math.min(10000,membershipHistoryPage(query.page));
  const from = typeof query.from === "string" && isCalendarDate(query.from) ? query.from : undefined;
  const to = typeof query.to === "string" && isCalendarDate(query.to) ? query.to : undefined;
  const plan = z.uuid().safeParse(query.plan).data;
  const sort = query.sort === "expiry" ? "expiry" : "latest";
  const paramsValid = !(query.from && !from || query.to && !to || from && to && from>to || query.plan && !plan);
  const filters = { status, search, plan, from, to, sort } satisfies RegisterFilters;
  const enhanced = paramsValid ? await readEnhancedMembershipRegister(access.supabase,gym,filters,page) : null;
  const useLegacy = enhanced?.kind === "pending" && !plan && !from && !to && sort === "latest";
  const legacyClock = useLegacy ? await readAttendanceClock(access.supabase,gym) : null;
  const legacyRows = legacyClock?.kind === "ready" ? await readMembershipRegister(access.supabase,gym,legacyClock.today,status,search,page) : null;
  const clock = enhanced?.kind === "ready" && enhanced.timezone && enhanced.today
    ? { today: enhanced.today, timezone: enhanced.timezone } : legacyClock?.kind === "ready" ? legacyClock : null;
  const result = enhanced?.kind === "ready" && !enhanced.invalid_selection ? enhanced : legacyRows;
  const plans = enhanced?.kind === "ready" ? enhanced.plans : [];
  const termSearch = membershipRegisterSearch(query);
  function pageHref(next: number) {
    const values = new URLSearchParams({ status, q: search, page: String(next), sort });
    if (from) values.set("from",from);
    if (to) values.set("to",to);
    if (plan) values.set("plan",plan);
    return base + "?" + values;
  }
  return <PortalShell gymId={gym} backHref={gymPortalHref(gym, "gym_admin")} backLabel="Gym Admin" operational>
    <OperationHeader compact gym={gymName} title="Membership register" emblem={<CalendarDays />}
      detail="Review saved membership terms and open the member’s record to manage renewals."
      actions={<Button variant="secondary" asChild><Link prefetch={false} href={billingHref(gym, "gym_admin")}>Billing & balances</Link></Button>} />
    <Card className="mt-5 rounded-2xl p-4 sm:p-5">
      <form action={base} method="get" className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FormField label="Search by name or number" name="q" type="search" maxLength={memberSearchLimit} defaultValue={search} />
        <label className="grid gap-2 text-sm font-bold">Term status
          <select name="status" defaultValue={status} className="h-12 rounded-md border border-control-border bg-surface-raised px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep">
            <option value="all">All terms</option><option value="current">Current</option>
            <option value="upcoming">Upcoming</option><option value="expired">Expired</option>
            <option value="suspended">Suspended</option><option value="cancelled">Cancelled</option>
          </select>
        </label>
        {(enhanced?.kind === "ready" || !paramsValid) && <>
          <label className="grid gap-2 text-sm font-bold">Plan
            <select name="plan" defaultValue={plan ?? ""} className="h-12 rounded-md border border-control-border bg-surface-raised px-3">
              <option value="">All plans</option>{plans.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          <FormField label="Expiry from" name="from" type="date" defaultValue={from} />
          <FormField label="Expiry through" name="to" type="date" defaultValue={to} />
          <label className="grid gap-2 text-sm font-bold">Sort by<select name="sort" defaultValue={sort} className="h-12 rounded-md border border-control-border bg-surface-raised px-3">
            <option value="latest">Latest start date</option><option value="expiry">Earliest expiry</option>
          </select></label>
        </>}
        <div className="flex flex-wrap gap-2"><Button type="submit" variant="secondary" className="min-h-12">Apply filters</Button>
          {(search || plan || from || to || status!=="all" || sort!=="latest" || !paramsValid) && <Button asChild variant="ghost"><Link href={base} prefetch={false}>Clear filters</Link></Button>}
        </div>
      </form>
    </Card>
    {result && clock ? <>
      <p className="mt-4 text-xs text-muted-foreground">Dates use {clock.timezone}. Balances reflect recognized obligations and recorded reversals.</p>
      {result.rows.length ? <ul aria-label="Membership terms" className="mt-4 grid gap-3">
        {result.rows.map(row => {
          const state = termStatus(clock.today,row.starts_on,row.ends_before,row.access_state);
          return <li key={row.id}>
            <Card className="grid min-w-0 gap-3 rounded-xl p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <Link className="rounded-sm font-bold text-sage-deep [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                  prefetch={false} href={memberProfileHref(gym, row.member.id)}>{row.member.full_name}</Link>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.member.member_number}</p>
              </div>
              <div className="min-w-0 text-sm">
                <Link href={base+"/"+row.id+termSearch} prefetch={false} className="rounded-sm font-bold text-sage-deep [overflow-wrap:anywhere] hover:underline focus-visible:outline-2">
                  {row.plan_name} · {formatPlanPrice(row.price_minor, row.currency, row.currency_minor_digits)}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {formatMembershipDate(row.starts_on)} to {formatMembershipDate(row.ends_before)} (expiry exclusive)
                </p>
                {"balance" in row && <p className="mt-1 text-xs text-muted-foreground">
                  {row.balance ? <>Paid {formatPlanPrice(row.balance.paid,row.currency,row.currency_minor_digits)} · Outstanding {formatPlanPrice(row.balance.outstanding,row.currency,row.currency_minor_digits)}</>
                    : "No recognized obligation"}
                </p>}
              </div>
              <Badge variant={state === "Active" ? "sage" : state === "Upcoming" || state === "Suspended" ? "gold" : "neutral"} className="w-fit">
                {state === "Active" ? "Current" : state}
              </Badge>
            </Card>
          </li>;
        })}
      </ul> : <p className="mt-4 text-sm text-muted-foreground" role="status">No membership terms match these filters.</p>}
      {(page > 1 || result.more) && <nav aria-label="Membership register pages" className="mt-4 flex flex-wrap items-center gap-3">
        {page > 1 && <Button variant="secondary" asChild><Link prefetch={false} href={pageHref(page - 1)}>Previous</Link></Button>}
        <span className="text-sm">Page {page}</span>
        {result.more && page < 10000 && <Button variant="secondary" asChild><Link prefetch={false} href={pageHref(page + 1)}>Next</Link></Button>}
      </nav>}
    </> : <Card className="mt-4 rounded-xl p-4"><p role="status" className="text-sm text-muted-foreground">
      {!paramsValid ? "Choose valid dates with the end on or after the start." :
        enhanced?.kind === "ready" && enhanced.invalid_selection ? "Choose a membership plan from this gym." :
        enhanced?.kind === "ready" && !enhanced.timezone || legacyClock?.kind === "unconfigured" ? "Set the gym timezone to review term status."
          : "Membership terms could not be loaded. Try again shortly."}
    </p></Card>}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<p role="status" className="p-5 text-sm text-muted-foreground">Loading membership terms…</p>}>
    <Register {...props} />
  </Suspense>;
}
