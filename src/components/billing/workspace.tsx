import { randomUUID } from "node:crypto";
import { ArrowUpRight, CircleDollarSign, CreditCard, ReceiptText } from "lucide-react";
import Link from "next/link";

import { billingAction } from "@/app/(portal)/gyms/[gymId]/[portal]/billing/actions";
import { OperationHeader,PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref,type GymRole } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { billingHref,billingPageSize,billingStatus,defaultLedgerFilters,ledgerEntryLabel,parseLedgerFilters,
  paymentMethodName,paymentReceiptHref,receiptLabel,type BillingView,type LedgerEntry,type Obligation } from "@/lib/billing/model";
import { readAdminPaymentHistory,readBillingBoard,readReceipt } from "@/lib/billing/read";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate,isCalendarDate } from "@/lib/memberships/dates";
import { reportsHref } from "@/lib/reports/model";

import { billingInput } from "@/lib/billing/model";
import { BillingField,BillingForm } from "./billing-form";
import { LedgerFilters } from "./ledger-filters";
import { PrintReceiptButton } from "./print-receipt-button";

type Context={membership:GymMembership;supabase:AuthenticatedUser["supabase"]};
export type BillingQuery=Record<string,string|string[]|undefined>;
const asDate=(value:unknown)=>typeof value==="string"&&isCalendarDate(value)?value:null;
const toPage=(value:unknown)=>typeof value==="string"&&/^[1-9]\d{0,2}$/.test(value)?Math.min(101,Number(value)):1;
const date=(value:string)=><time dateTime={value}>{formatMembershipDate(value)}</time>;
const amount=(value:string,row:{currency:string;currency_minor_digits:number})=>formatPlanPrice(value,row.currency,row.currency_minor_digits);
const methodName=paymentMethodName;

export function BillingLoading() {
  return <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-7" aria-busy="true">
    <p role="status" className="text-sm font-semibold text-muted-foreground">Loading billing…</p>
    <Skeleton className="h-32 w-full rounded-2xl motion-reduce:animate-none" />
    <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" /><Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" /></div>
  </main>;
}

function Notice({title,detail}:{title:string;detail:string}) {
  return <Card className="rounded-2xl p-4"><EmptyState title={title} description={detail} icon={<ReceiptText aria-hidden="true" className="size-5" />} /></Card>;
}

function Failure({kind}:{kind:"pending"|"unavailable"|"denied"}) {
  return <Notice title={kind==="pending"?"Billing awaiting activation":kind==="denied"?"Receipt unavailable":"Unable to load billing"}
    detail={kind==="pending"?"This environment is awaiting the manual billing migration.":kind==="denied"?"Open a receipt from your authorized payment history.":"Reload the page to try again."} />;
}

function BalanceCard({term,gymId,admin}:{term:Obligation;gymId:string;admin:boolean}) {
  const status=billingStatus(term);
  return <Card className="flex h-full min-w-0 flex-col gap-4 rounded-2xl p-4 sm:p-5">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        {admin?<p className="text-xs font-bold text-muted-foreground [overflow-wrap:anywhere]">{term.full_name} · {term.member_number}</p>:null}
        <h3 className="mt-0.5 text-lg font-extrabold [overflow-wrap:anywhere]">{term.plan_name}</h3>
      </div>
      <Badge className="rounded-full" variant={status==="Paid"?"sage":status==="Outstanding"?"gold":"neutral"}>{status}</Badge>
    </div>
    <p className="text-sm text-muted-foreground">{date(term.starts_on)} to {date(term.ends_before)} <span className="text-xs">(exclusive)</span></p>
    <dl className="grid gap-3 rounded-xl bg-background/75 p-3 text-sm tabular-nums sm:grid-cols-3">
      <div><dt className="text-xs font-bold text-muted-foreground">Term price</dt><dd className="font-bold [overflow-wrap:anywhere]">{amount(term.price_minor,term)}</dd></div>
      <div><dt className="text-xs font-bold text-muted-foreground">Paid</dt><dd className="font-bold [overflow-wrap:anywhere]">{amount(term.paid_minor,term)}</dd></div>
      <div><dt className="text-xs font-bold text-muted-foreground">Outstanding</dt><dd className="font-extrabold text-sage-deep [overflow-wrap:anywhere]">{amount(term.outstanding_minor,term)}</dd></div>
    </dl>
    {admin&&status!=="Paid"?<details className="mt-auto rounded-xl border border-border px-3 py-2.5">
      <summary className="cursor-pointer text-sm font-bold text-sage-deep">Record payment</summary>
      <div className="mt-3">
        <BillingForm label="Save payment" action={billingAction.bind(null,gymId,{kind:"payment",term:term.id,request:randomUUID(),digits:term.currency_minor_digits})}>
          <div className="grid gap-3 sm:grid-cols-2">
            <BillingField label={"Amount · "+term.currency}><input name="amount" inputMode="decimal" className={billingInput} required maxLength={24} /></BillingField>
            <BillingField label="Method"><select name="method" className={billingInput}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="external_card">External card</option></select></BillingField>
          </div>
          <BillingField label="Reference for bank transfer or external card"><input name="reference" className={billingInput} maxLength={120} autoComplete="off" /></BillingField>
          <p className="text-xs text-muted-foreground">For an external card payment, use the processor’s receipt reference and leave the note blank. This records a payment already made outside Studio Precision.</p>
          <BillingField label="Internal note"><textarea name="memo" className={billingInput} rows={2} maxLength={500} /></BillingField>
        </BillingForm>
      </div>
    </details>:null}
  </Card>;
}

function EntryList({entries,gymId,role,query}:{entries:LedgerEntry[];gymId:string;role:GymRole;query:Record<string,string|number|undefined>}) {
  return <Card className="overflow-hidden rounded-2xl">
    <ul className="divide-y divide-border">{entries.map(entry=><li key={entry.id} className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3 p-4 sm:p-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-gold-soft text-gold-deep"><ReceiptText aria-hidden="true" className="size-4" /></span>
      <div className="min-w-[10rem] flex-1">
        <p className="font-extrabold [overflow-wrap:anywhere]">{receiptLabel(entry.receipt_number)} · {entry.plan_name}</p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{role==="gym_admin"?entry.full_name+" · ":""}{date(entry.recorded_on)} · {methodName(entry.method)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2"><Badge className="rounded-full" variant={entry.reversal_of||entry.status==="reversed"||entry.status==="partially_reversed"?"gold":"sage"}>{ledgerEntryLabel(entry)}</Badge>
        <strong className="text-sm tabular-nums">{entry.reversal_of?"−":""}{amount(entry.amount_minor,entry)}</strong></div>
      <Button size="sm" variant="secondary" asChild><Link prefetch={false} href={paymentReceiptHref(gymId,role,entry.id,query)}>Open receipt<ArrowUpRight aria-hidden="true" /></Link></Button>
    </li>)}</ul>
  </Card>;
}

function UnbilledTerm({term,gymId}:{term:Obligation;gymId:string}) {
  return <Card className="min-w-0 space-y-3 rounded-2xl p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-bold text-muted-foreground [overflow-wrap:anywhere]">{term.full_name} · {term.member_number}</p>
        <h3 className="text-lg font-extrabold [overflow-wrap:anywhere]">{term.plan_name}</h3>
      </div>
      <Badge className="rounded-full" variant="neutral">Unbilled</Badge>
    </div>
    <p className="text-sm text-muted-foreground">{date(term.starts_on)} to {date(term.ends_before)} (exclusive)</p>
    <p className="text-sm font-bold tabular-nums">Saved term price {amount(term.price_minor,term)}</p>
    <details className="rounded-xl border border-border px-3 py-2.5">
      <summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2 focus-visible:outline-offset-2">Confirm billing obligation</summary>
      <p className="my-3 text-sm text-muted-foreground">Confirm this only when the gym has agreed to bill the saved price for this term. It creates a balance due without recording payment.</p>
      <BillingForm label="Confirm obligation" action={billingAction.bind(null,gymId,{kind:"recognize",term:term.id})}>
        <label className="flex items-start gap-2 text-sm font-semibold">
          <input name="confirm" value="yes" type="checkbox" required className="mt-0.5 size-4 shrink-0 accent-sage-deep" />This term should be billed
        </label>
      </BillingForm>
    </details>
  </Card>;
}

export async function BillingWorkspace({membership,supabase,query}:Context&{query:BillingQuery}) {
  const {gymId,gymName,role}=membership;
  const admin=role==="gym_admin";
  const view:BillingView=query.view==="ledger"?"ledger":admin&&query.view==="unbilled"?"unbilled":"balances";
  const page=toPage(query.page);
  const from=asDate(query.from);
  const to=asDate(query.to);
  const canFilterLedger=admin&&view==="ledger";
  const filters=canFilterLedger?parseLedgerFilters(query):defaultLedgerFilters;
  const invalidDates=Boolean((query.from&&!from)||(query.to&&!to)||(from&&to&&from>to));
  const search=admin&&typeof query.q==="string"?query.q.trim().slice(0,120):"";
  const result=invalidDates||!filters?null:canFilterLedger
    ?await readAdminPaymentHistory(supabase,gymId,search,from,to,page,filters)
    :await readBillingBoard(supabase,gymId,view,search,from,to,page);
  const base=billingHref(gymId,role);
  const params=(current:BillingView,position?:number)=>({view:current==="balances"?undefined:current,q:search,
    from:from??undefined,to:to??undefined,page:position,...(current==="ledger"&&canFilterLedger&&filters?filters:{})});
  const url=(current:BillingView,position?:number)=>billingHref(gymId,role,params(current,position));
  const filtered=canFilterLedger&&filters&&(filters.method!=="all"||filters.status!=="all"||filters.sort!=="newest");
  const tabs:BillingView[]=admin?["balances","unbilled","ledger"]:["balances","ledger"];
  return <PortalShell gymId={gymId} backHref={gymPortalHref(gymId,role)} backLabel="Back to workspace" operational>
    <OperationHeader gym={gymName} title={admin?"Payments & balances":"My billing"} emblem={<CreditCard />}
      detail={admin?"Record confirmed offline payments and review outstanding membership balances.":"Review your membership balances and open payment receipts."} />
    <div className="mt-5 space-y-5">
      <nav aria-label="Billing views" className="flex flex-wrap gap-2">
        {tabs.map(tab=><Button key={tab} asChild variant={view===tab?"primary":"secondary"}><Link prefetch={false}
          href={url(tab)} aria-current={view===tab?"page":undefined}>{tab==="balances"?"Membership balances":tab==="unbilled"?"Unbilled terms":"Payment history"}</Link></Button>)}
        <Button asChild variant="secondary"><Link prefetch={false} href={base+"/online"}>Online payments</Link></Button>
      </nav>
      <Card className="rounded-2xl p-4 sm:p-5">
        <form className="flex min-w-0 flex-wrap items-end gap-3" action={base} method="get" aria-label="Filter billing">
          {view!=="balances"?<input type="hidden" name="view" value={view} />:null}
          {admin?<div className="min-w-0 basis-full sm:min-w-44 sm:flex-1"><BillingField label="Find a member"><input name="q" type="search" className={billingInput}
            key={search} defaultValue={search} placeholder="Name or member number" maxLength={120} /></BillingField></div>:null}
          <BillingField label={view==="ledger"?"Recorded from":"Term start from"}><input name="from" type="date" className={billingInput} defaultValue={from??""} /></BillingField>
          <BillingField label={view==="ledger"?"Recorded to":"Term start to"}><input name="to" type="date" className={billingInput} defaultValue={to??""} /></BillingField>
          {canFilterLedger?<LedgerFilters filters={filters??defaultLedgerFilters} />:null}
          <Button type="submit" variant="secondary">Apply filters</Button>
          {search||from||to||filtered||!filters||invalidDates?<Button asChild variant="ghost"><Link prefetch={false} href={billingHref(gymId,role,{view:view==="balances"?undefined:view})}>Clear</Link></Button>:null}
        </form>
      </Card>
      {!result?<p role="alert" className="rounded-lg border border-border p-3 text-sm text-danger">{filters?"Choose a valid date range ending on or after the start date.":"Choose a supported payment method, status and sort order."}</p>:
        result.kind!=="ready"?<Failure kind={result.kind} />:<>
          <PanelHeading title={view==="ledger"?"Payment entries":view==="unbilled"?"Unbilled terms":"Membership balances"} icon={<CircleDollarSign aria-hidden="true" />} />
          {view==="ledger"?result.data.entries.length?<EntryList entries={result.data.entries.slice(0,billingPageSize)} gymId={gymId} role={role}
            query={canFilterLedger?params("ledger",page):{}} />:
            <Notice title="No payment entries" detail="Receipts and reversals will appear here when they match the selected filters." />:
            result.data.obligations.length?<ul className="grid gap-4 lg:grid-cols-2">{result.data.obligations.slice(0,billingPageSize).map((term,index)=><li key={term.id} className="min-w-0">
              {/* // MOTION: Use the shared reduced-motion-aware reveal to bring the first balance cards into view in order. */}
              <OperationReveal delay={Math.min(index,4)*0.04} className="h-full">{view==="unbilled"?<UnbilledTerm term={term} gymId={gymId} />:
                <BalanceCard term={term} gymId={gymId} admin={admin} />}</OperationReveal>
            </li>)}</ul>:<Notice title={view==="unbilled"?"No unbilled terms":"No membership balances"}
              detail={view==="unbilled"?"Unbilled membership terms appear here for Gym Admin review.":"Only confirmed obligations appear in membership balances."} />}
          {page>1||result.data.entries.length>billingPageSize||result.data.obligations.length>billingPageSize?<nav aria-label="Billing pages" className="flex flex-wrap items-center gap-3">
            {page>1?<Button variant="secondary" asChild><Link prefetch={false} href={url(view,page-1)}>Previous</Link></Button>:null}
            <span className="text-sm font-semibold">Page {page}</span>
            {page<101&&(result.data.entries.length>billingPageSize||result.data.obligations.length>billingPageSize)?<Button variant="secondary" asChild><Link prefetch={false} href={url(view,page+1)}>Next</Link></Button>:null}
          </nav>:null}
        </>}
    </div>
  </PortalShell>;
}

export async function BillingReceipt({membership,supabase,entryId,query}:Context&{entryId:string;query:BillingQuery}) {
  const {gymId,gymName,role}=membership;
  const result=await readReceipt(supabase,gymId,entryId);
  const entry=result.kind==="ready"?result.data:null;
  const relatedEntry=entry?.reversal_of??entry?.reversed_by;
  const filters=parseLedgerFilters(query);
  const position=toPage(query.page);
  const returnQuery=role==="gym_admin"?{method:filters&&filters.method!=="all"?filters.method:undefined,
    status:filters&&filters.status!=="all"?filters.status:undefined,sort:filters&&filters.sort!=="newest"?filters.sort:undefined,
    from:asDate(query.from)??undefined,to:asDate(query.to)??undefined,
    q:typeof query.q==="string"?query.q.trim().slice(0,120):undefined,page:position>1?position:undefined}:{};
  const fromReport=role==="gym_admin"&&query.source==="reconciliation";
  const back=fromReport?reportsHref(gymId,{view:"ledger",...returnQuery}):billingHref(gymId,role,{view:"ledger",...returnQuery});
  return <PortalShell gymId={gymId} backHref={back} backLabel={fromReport?"Back to reconciliation":"Back to payment history"} operational>
    <OperationHeader compact gym={gymName} title={entry?receiptLabel(entry.receipt_number):"Payment receipt"} emblem={<ReceiptText />}
      detail={entry?entry.method==="online"?(entry.reversal_of?"Verified provider refund":"Verified online settlement"):entry.reversal_of?"Recorded reversal":"Recorded offline payment":"View an authorized receipt from your payment history."} />
    <div className="mt-5 max-w-2xl">
      {result.kind!=="ready"?<Failure kind={result.kind} />:entry?<Card id="print-payment-receipt" data-print-document className="space-y-4 rounded-2xl p-4 sm:p-6">
        <div className="hidden print:block">
          <p className="font-bold">{entry.issuer_name??gymName}</p>
          <h1 className="text-xl font-extrabold">{receiptLabel(entry.receipt_number)}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-2xl font-extrabold tracking-tight text-sage-deep tabular-nums">{entry.reversal_of?"−":""}{amount(entry.amount_minor,entry)}</p>
          <Badge variant={entry.reversal_of||entry.reversed_by||entry.status==="partially_reversed"?"gold":"sage"} className="rounded-full">
            {entry.reversed_by?"Reversed":entry.status==="partially_reversed"||entry.reversal_of?ledgerEntryLabel(entry):"Recorded"}
          </Badge>
        </div>
        <dl className="grid gap-4 border-y border-border py-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-bold text-muted-foreground">Receipt issuer</dt><dd className="font-semibold [overflow-wrap:anywhere]">{entry.issuer_name??"Issuer details were not captured"}</dd>
            {entry.issuer_premises ? <dd className="whitespace-pre-line break-words">{entry.issuer_premises}</dd> : null}</div>
          <div><dt className="text-xs font-bold text-muted-foreground">Membership</dt><dd className="font-semibold [overflow-wrap:anywhere]">{entry.plan_name}</dd></div>
          <div><dt className="text-xs font-bold text-muted-foreground">Member</dt><dd className="font-semibold [overflow-wrap:anywhere]">{entry.full_name} · {entry.member_number}</dd></div>
          <div><dt className="text-xs font-bold text-muted-foreground">Method</dt><dd className="font-semibold">{methodName(entry.method)}</dd></div>
          <div><dt className="text-xs font-bold text-muted-foreground">Recorded on</dt><dd className="font-semibold">{date(entry.recorded_on)} · {entry.timezone}</dd></div>
          <div><dt className="text-xs font-bold text-muted-foreground">Recorded by</dt><dd className="font-semibold [overflow-wrap:anywhere]">
            {entry.method==="online"?"Online payment service":role==="gym_admin"?(entry.recorder_label??"Gym staff (name unavailable)"):"Gym staff"}</dd></div>
          {entry.reference?<div><dt className="text-xs font-bold text-muted-foreground">Reference</dt><dd className="font-semibold [overflow-wrap:anywhere]">{entry.reference}</dd></div>:null}
          {entry.memo?<div className="print:hidden"><dt className="text-xs font-bold text-muted-foreground">Internal note</dt><dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.memo}</dd></div>:null}
        </dl>
        {entry.corrections?.length ? <section aria-label="Recorded corrections" className="space-y-2">
          <p className="text-sm font-semibold">Total corrected {amount(entry.reversed_minor??"0",entry)}</p>
          <ul className="divide-y divide-border">
            {entry.corrections.map(correction=><li key={correction.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{date(correction.recorded_on)} · {amount(correction.amount_minor,entry)}{correction.reference ? " · External refund recorded":""}</span>
              <Link className="font-semibold text-sage-deep underline-offset-4 hover:underline print:hidden" prefetch={false}
                href={paymentReceiptHref(gymId,role,correction.id,{...returnQuery,source:fromReport?"reconciliation":undefined})}>
                {entry.reversed_by===correction.id?"Open reversal receipt":"Correction receipt"}
              </Link>
            </li>)}
          </ul>
          {entry.corrections.length===12 ? <p className="text-xs text-muted-foreground">Showing the latest 12 corrections. See payment history for older entries.</p> : null}
        </section> : null}
        <PrintReceiptButton />
        {relatedEntry&&(!entry.corrections?.length || entry.reversal_of)?<Button variant="secondary" className="ms-2 print:hidden" asChild><Link prefetch={false}
          href={paymentReceiptHref(gymId,role,relatedEntry,{...returnQuery,source:fromReport?"reconciliation":undefined})}>
          {entry.reversal_of?"Open original receipt":"Open reversal receipt"}</Link></Button>:null}
        {role==="gym_admin"&&entry.method!=="online"&&!entry.reversal_of&&!entry.reversed_by?<details className="rounded-xl border border-border p-3 print:hidden">
          <summary className="cursor-pointer text-sm font-bold">Record a payment correction</summary>
          <p className="my-3 text-sm text-muted-foreground">The original receipt stays in history. Leave the amount blank to correct the remaining amount. Record an external refund only after it has been confirmed outside Studio Precision.</p>
          <BillingForm label="Confirm reversal" action={billingAction.bind(null,gymId,{kind:"reverse",term:entry.obligation_id,entry:entry.id,request:randomUUID(),digits:entry.currency_minor_digits})}>
            <BillingField label={`Correction amount · ${entry.currency} (optional)`}><input name="amount" inputMode="decimal" className={billingInput} maxLength={24}/></BillingField>
            <BillingField label="Confirmed external refund reference (optional)"><input name="externalReference" autoComplete="off" className={billingInput} maxLength={80}/></BillingField>
            <BillingField label="Reason"><textarea name="memo" rows={3} required maxLength={500} className={billingInput} /></BillingField>
          </BillingForm>
        </details>:null}
      </Card>:null}
    </div>
  </PortalShell>;
}
