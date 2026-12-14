import { randomUUID } from "node:crypto";
import { ArrowUpRight, CalendarClock, CreditCard, ReceiptText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { onlinePaymentAction } from "@/app/(portal)/gyms/[gymId]/[portal]/billing/online/actions";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { billingHref, billingInput, type Obligation } from "@/lib/billing/model";
import { readBillingBoard } from "@/lib/billing/read";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate, isCalendarDate } from "@/lib/memberships/dates";
import { onlinePaymentPageSize, readOnlinePayments, type CheckoutAttempt } from "@/lib/payments/read";
import { simulatorAvailable } from "@/lib/payments/simulator";

import { BillingField, BillingForm } from "./billing-form";
import { RecurringConsent, RecurringEvidence, RecurringReviewQueue } from "./recurring-consent";
import type { BillingQuery } from "./workspace";

const stateLabels: Record<CheckoutAttempt["state"], string> = {
  initiated: "Initiated", pending: "Pending", authorized: "Authorized", settled: "Settled",
  failed: "Failed", cancelled: "Cancelled", refunded: "Refunded", disputed: "Disputed",
};

function dateFilter(input: unknown) {
  return typeof input === "string" && isCalendarDate(input) ? input : null;
}

function formatAmount(amount: string, currency: string, digits: number) {
  return formatPlanPrice(amount, currency, digits);
}

function PaymentAttemptCard({ attempt: a, gym, base, admin, local }: {
  attempt: CheckoutAttempt; gym: string; base: string; admin: boolean; local: boolean;
}) {
  const canSimulate = local && !admin && a.reconciliation !== "review" && ["initiated", "pending", "authorized"].includes(a.state);
  const matched = a.reconciliation === "matched";
  return <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-bold text-muted-foreground">{a.provider === "simulator" ? "Local simulator" : "Safepay"}</p>
        <h3 className="mt-0.5 text-lg font-extrabold [overflow-wrap:anywhere]">{a.plan_name}</h3>
        {a.member_name ? <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{a.member_name}</p> : null}
      </div>
      <Badge variant={matched ? "sage" : a.reconciliation === "review" ? "gold" : "neutral"} className="rounded-full">
        {a.state === "settled" && !matched ? "Settlement under review" : stateLabels[a.state]}
      </Badge>
    </div>
    <dl className="grid gap-3 rounded-xl bg-background/80 p-3 sm:grid-cols-2">
      <div><dt className="text-xs font-bold text-muted-foreground">Checkout amount</dt>
        <dd className="font-extrabold tabular-nums text-sage-deep">{formatAmount(a.amount_minor, a.currency, a.digits)}</dd></div>
      <div><dt className="text-xs font-bold text-muted-foreground">Reconciliation</dt>
        <dd className="text-sm font-bold">{matched ? "Matched to ledger" : a.reconciliation === "review" ? "Needs review" : "No entry posted"}</dd></div>
      <div><dt className="text-xs font-bold text-muted-foreground">Initiated on</dt>
        <dd className="text-sm"><time dateTime={a.created_on}>{formatMembershipDate(a.created_on)}</time></dd></div>
      {a.provider_transaction ? <div className="sm:col-span-2"><dt className="text-xs font-bold text-muted-foreground">Provider transaction</dt>
        <dd className="text-sm tabular-nums [overflow-wrap:anywhere]">{a.provider_transaction}</dd></div> : null}
      {a.refund_state ? <div><dt className="text-xs font-bold text-muted-foreground">Refund</dt><dd className="text-sm">{a.refund_state === "confirmed" ? "Confirmed" : "Requested"}</dd></div> : null}
      {a.disputes ? <div><dt className="text-xs font-bold text-muted-foreground">Dispute notices</dt><dd className="text-sm tabular-nums">{a.disputes}</dd></div> : null}
    </dl>
    {a.receipt_id ? <Button asChild variant="secondary" size="sm"><Link prefetch={false} href={base + "/" + a.receipt_id}>
      Open verified receipt <ArrowUpRight aria-hidden="true" />
    </Link></Button> : null}
    {a.refund_receipt_id ? <Button asChild variant="secondary" size="sm"><Link prefetch={false} href={base + "/" + a.refund_receipt_id}>
      Open refund receipt <ArrowUpRight aria-hidden="true" />
    </Link></Button> : null}
    {canSimulate ? <BillingForm label="Send test notification" action={onlinePaymentAction.bind(null, gym, { kind: "simulate", attempt: a.id, refund: false })}>
      <BillingField label="Simulated provider response"><select name="outcome" defaultValue="pending" className={billingInput}>
        <option value="pending">Pending</option><option value="authorized">Authorized</option><option value="settled">Verified settlement</option>
        <option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="timeout">Network timeout</option>
      </select></BillingField>
    </BillingForm> : null}
    {admin && local && matched && a.state === "settled" ? a.refund_state === "requested"
      ? <BillingForm label="Simulate refund confirmation" action={onlinePaymentAction.bind(null, gym, { kind: "simulate", attempt: a.id, refund: true })}>
        <input type="hidden" name="outcome" value="refunded" />
      </BillingForm>
      : <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer rounded-sm text-sm font-bold focus-visible:outline-2 focus-visible:outline-sage-deep">Request a full refund</summary>
        <div className="mt-3"><BillingForm label="Request refund" action={onlinePaymentAction.bind(null, gym, { kind: "refund", attempt: a.id })}>
          <label className="flex items-start gap-2 text-sm"><input required type="checkbox" name="confirm" value="yes" className="mt-1 accent-sage-deep" />Confirm the full amount</label>
        </BillingForm></div>
      </details> : null}
  </Card>;
}

function BalanceChoices({ gym, terms }: { gym: string; terms: Obligation[] }) {
  return <section className="space-y-3">
    <PanelHeading title="Outstanding balances" icon={<CreditCard aria-hidden="true" />} />
    {terms.length ? <div className="grid gap-3 md:grid-cols-2">{terms.map(t => <Card key={t.id} className="min-w-0 space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-extrabold [overflow-wrap:anywhere]">{t.plan_name}</h3>
        <p className="font-extrabold tabular-nums text-sage-deep">{formatAmount(t.outstanding_minor, t.currency, t.currency_minor_digits)}</p>
      </div>
      <p className="text-sm text-muted-foreground">Term starts {formatMembershipDate(t.starts_on)}</p>
      <BillingForm label="Start checkout" action={onlinePaymentAction.bind(null, gym, { kind: "checkout", term: t.id, request: randomUUID() })}>
        <BillingField label="Payment method"><select name="confirm" className={billingInput}><option value="simulator">Local simulator · no charge</option></select></BillingField>
      </BillingForm>
    </Card>)}</div> : <p className="rounded-xl border border-border bg-surface-raised p-4 text-sm text-muted-foreground">No outstanding confirmed balances on this page. <Link className="font-bold underline" href={billingHref(gym, "member")}>View all balances</Link></p>}
  </section>;
}

export async function OnlinePaymentWorkspace({ membership, supabase, query }: {
  membership: GymMembership; supabase: AuthenticatedUser["supabase"]; query: BillingQuery;
}) {
  const { gymId: gym, gymName, role } = membership;
  const admin = role === "gym_admin";
  const base = billingHref(gym, role);
  const path = base + "/online";
  const page = typeof query.page === "string" && /^[1-9]\d{0,2}$/.test(query.page) ? Math.min(101, Number(query.page)) : 1;
  const balancePage = typeof query.balances === "string" && /^[1-9]\d{0,2}$/.test(query.balances) ? Math.min(101, Number(query.balances)) : 1;
  const selected = z.uuid().safeParse(query.attempt).data ?? null;
  const search = admin && typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
  const from = dateFilter(query.from);
  const to = dateFilter(query.to);
  const invalid = from !== null && to !== null && from > to;
  const result = invalid ? null : await readOnlinePayments(supabase, gym, { selected, search, from, to, page });
  const data = result?.kind === "ready" ? result.data : null;
  const local = simulatorAvailable() && data?.connected === true;
  const balances = local && !admin && !selected ? await readBillingBoard(supabase, gym, "balances", "", null, null, balancePage) : null;
  function link(position: number) {
    const params = new URLSearchParams({ page: String(position) });
    if (search) params.set("q", search);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return path + "?" + params;
  }

  return <PortalShell gymId={gym} backHref={base} backLabel="Back to billing" operational>
    <OperationHeader gym={gymName} title="Online payments" emblem={<CreditCard aria-hidden="true" />}
      detail={admin ? "Review checkout activity, provider refunds, and the entries matched to your gym’s ledger." : "Review payment activity and open receipts after a verified settlement."} />
    <div className="mt-5 space-y-5">
      {invalid || !data ? <Card className="rounded-2xl p-5"><EmptyState
        title={invalid ? "Check the date range" : result?.kind === "pending" ? "Online payments awaiting database activation" : "Unable to load online payments"}
        description={invalid ? "Choose an end date on or after the start date." : result?.kind === "pending" ? "Existing billing balances and receipts remain available." : "Reload the page to try again."}
        icon={<ReceiptText aria-hidden="true" />} />
        <Button asChild variant="secondary"><Link href={invalid ? path : base}>{invalid ? "Clear filters" : "Open billing"}</Link></Button>
      </Card> : <>
        <Card className="flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="size-4 text-sage-deep" aria-hidden="true" />Payment connection</div>
          <Badge variant={local ? "sage" : "neutral"} className="rounded-full">{local ? "Local simulation · no charges" : "No live provider connected"}</Badge>
        </Card>
        {balances?.kind === "ready" ? <>
          <BalanceChoices gym={gym} terms={balances.data.obligations.slice(0, 12).filter(t => t.outstanding_minor !== "0")} />
          {balancePage > 1 || balances.data.obligations.length > 12 ? <nav aria-label="Outstanding balance pages" className="flex flex-wrap items-center gap-3">
            {balancePage > 1 ? <Button asChild variant="secondary"><Link href={path + "?balances=" + (balancePage - 1)}>Previous balances</Link></Button> : null}
            {balancePage < 101 && balances.data.obligations.length > 12 ? <Button asChild variant="secondary"><Link href={path + "?balances=" + (balancePage + 1)}>More balances</Link></Button> : null}
          </nav> : null}
        </> : null}
        {balances && balances.kind !== "ready" ? <p role="alert" className="text-sm text-danger">Outstanding balances could not be loaded. Open billing before starting checkout.</p> : null}
        <section className="space-y-3">
          <PanelHeading title={selected ? "Checkout details" : "Checkout history"} icon={<ReceiptText aria-hidden="true" />} />
          {selected ? <Button asChild variant="secondary"><Link prefetch={false} href={path}>All checkout activity</Link></Button> :
            <Card className="rounded-2xl p-4"><form action={path} method="get" aria-label="Filter online payments"
              className="flex min-w-0 flex-wrap items-end gap-3">
              {admin ? <div className="min-w-0 basis-full sm:min-w-44 sm:flex-1"><BillingField label="Find a member"><input name="q" type="search" maxLength={120} defaultValue={search} className={billingInput} /></BillingField></div> : null}
              <BillingField label="From"><input name="from" type="date" defaultValue={from ?? ""} className={billingInput} /></BillingField>
              <BillingField label="To"><input name="to" type="date" defaultValue={to ?? ""} className={billingInput} /></BillingField>
              <Button variant="secondary" type="submit">Apply filters</Button>
            </form></Card>}
          {data.attempts.length ? <ul className="grid gap-4 lg:grid-cols-2">{data.attempts.slice(0, onlinePaymentPageSize).map((attempt, index) =>
            <li key={attempt.id} className="min-w-0">
              {/* // MOTION: Briefly stagger visible checkout cards using the shared reduced-motion-aware reveal. */}
              <OperationReveal delay={Math.min(index, 4) * 0.04}><PaymentAttemptCard gym={gym} base={base} admin={admin} local={local} attempt={attempt} /></OperationReveal>
            </li>)}</ul> : <Card className="rounded-2xl p-4"><EmptyState title={selected ? "Checkout unavailable" : "No checkout activity"} description="Authorized attempts appear here when they match the selected filters." icon={<ReceiptText aria-hidden="true" />} /></Card>}
          {page > 1 || data.attempts.length > onlinePaymentPageSize ? <nav aria-label="Checkout pages" className="flex flex-wrap items-center gap-3">
            {page > 1 ? <Button asChild variant="secondary"><Link href={link(page - 1)}>Previous</Link></Button> : null}
            <span className="text-sm font-semibold">Page {page}</span>
            {page < 101 && data.attempts.length > onlinePaymentPageSize ? <Button asChild variant="secondary"><Link href={link(page + 1)}>Next</Link></Button> : null}
          </nav> : null}
        </section>
        {local && !admin ? <RecurringConsent gym={gym} supabase={supabase} /> : null}
        {local ? <RecurringEvidence gym={gym} role={admin ? "gym_admin" : "member"} supabase={supabase} /> : null}
        {local && admin ? <RecurringReviewQueue gym={gym} supabase={supabase} /> : null}
        {!admin ? <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
          <PanelHeading title="Renewal review" detail="Save a preference to review your next renewal. This does not enroll you in automatic charges." icon={<CalendarClock aria-hidden="true" />} />
          {data.preference?.opted_in ? <p className="text-sm font-bold">Preference saved{data.preference.next_review_on ? " · " + formatMembershipDate(data.preference.next_review_on) : ""}</p> : null}
          <BillingForm label={data.preference?.opted_in ? "Cancel preference" : "Save renewal review preference"}
            action={onlinePaymentAction.bind(null, gym, { kind: "preference", enabled: !data.preference?.opted_in })}>
            <input type="hidden" name="confirm" value="yes" />
          </BillingForm>
        </Card> : null}
      </>}
    </div>
  </PortalShell>;
}
