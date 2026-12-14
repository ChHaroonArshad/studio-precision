import { CalendarClock } from "lucide-react";
import { z } from "zod";
import { recognizeRecurringReview, saveRecurringConsent } from "@/app/(portal)/gyms/[gymId]/[portal]/billing/online/recurring-actions";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { BillingForm } from "./billing-form";

const statusCounts=z.object({
  pending:z.number().int().nonnegative(),review:z.number().int().nonnegative(),processed:z.number().int().nonnegative(),
});

export async function RecurringEvidence({gym,role,supabase}:{
  gym:string;role:"gym_admin"|"member";supabase:AuthenticatedUser["supabase"];
}) {
  const {data,error}=await supabase.rpc("read_synthetic_recurring_status",{p_gym:gym,p_role:role});
  const counts=error ? undefined : statusCounts.safeParse(data).data;
  return <Card className="min-w-0 space-y-3 rounded-2xl p-4 sm:p-5">
    <PanelHeading title="Synthetic renewal evidence" detail="Latest 1,000 events. Evidence processing never posts a payment or creates a renewal."
      icon={<CalendarClock aria-hidden="true" />} />
    {!counts ? <p role="status" className="text-sm text-muted-foreground">Evidence status is currently unavailable.</p>
      : counts.pending+counts.review+counts.processed===0 ? <p className="text-sm text-muted-foreground">No synthetic renewal events yet.</p>
      : <dl className="grid gap-2 sm:grid-cols-3">
        {([["Pending",counts.pending],["Flagged for review",counts.review],["Evidence processed",counts.processed]] as const).map(([label,value])=>
          <div key={label} className="min-w-0 rounded-lg border border-border p-3">
            <dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 font-bold tabular-nums">{value}</dd>
          </div>)}
      </dl>}
  </Card>;
}

const money=z.string().regex(/^[1-9][0-9]{0,11}$/);
const currency=z.string().regex(/^[A-Z]{3}$/);
const digits=z.number().int().min(0).max(3);
const months=z.number().int().min(1).max(60);

const reviews = z.array(z.object({
  event_id: z.string().regex(/^evt_[A-Za-z0-9]{6,64}$/), full_name: z.string(),
  starts_on: z.iso.date(), ends_before: z.iso.date(), amount_minor: money,
  currency, digits, term_id: z.uuid().nullable(),
})).max(12);

export async function RecurringReviewQueue({ gym, supabase }: { gym: string; supabase: AuthenticatedUser["supabase"] }) {
  const { data, error } = await supabase.rpc("read_synthetic_recurring_reviews", { p_gym: gym });
  const entries = error ? undefined : reviews.safeParse(data).data;
  return <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-6">
    <PanelHeading title="Renewal review" icon={<CalendarClock aria-hidden="true" />}
      detail="Review synthetic invoice evidence against a matching saved renewal. Confirming the obligation records an amount due and leaves the payment ledger unchanged." />
    {!entries ? <p role="status" className="text-sm text-muted-foreground">The renewal review queue is unavailable.</p>
      : !entries.length ? <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No recent evidence is awaiting recognition.</p>
      : <ul className="grid gap-3 lg:grid-cols-2">{entries.map(entry => <li key={entry.event_id} className="min-w-0">
        {/* MOTION: Reveal the review card through the shared preference-aware transition. */}
        <OperationReveal className="h-full rounded-xl border border-border bg-background/65 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 font-extrabold [overflow-wrap:anywhere]">{entry.full_name}</h3>
            <Badge variant={entry.term_id ? "sage" : "gold"}>{entry.term_id ? "Matching term" : "Awaiting matching term"}</Badge>
          </div>
          <p className="mt-2 text-lg font-extrabold tabular-nums text-sage-deep">{formatPlanPrice(entry.amount_minor, entry.currency, entry.digits)}</p>
          <p className="mt-1 text-sm text-muted-foreground">Starts {formatMembershipDate(entry.starts_on)} · Expires {formatMembershipDate(entry.ends_before)} (exclusive)</p>
          <div className="mt-4 border-t border-border pt-3">
            {entry.term_id ? <BillingForm label="Recognize obligation" action={recognizeRecurringReview.bind(null, gym, entry.event_id)}>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input className="size-4 shrink-0 accent-primary" type="checkbox" name="confirm" value="yes" required />
                Confirm the billing obligation for this saved term.
              </label>
            </BillingForm> : <p className="text-sm text-muted-foreground">Save a renewal with the matching dates and plan terms before recognizing this obligation.</p>}
          </div>
        </OperationReveal>
      </li>)}</ul>}
  </Card>;
}

const result=z.object({
  term:z.object({ id:z.uuid(),plan_name:z.string(),price_minor:money,currency,currency_minor_digits:digits,
    duration_months:months,ends_before:z.iso.date() }).nullable(),
  consent:z.object({ id:z.uuid(),amount_minor:money,currency,digits,duration_months:months,
    terms_version:z.literal("simulation-v1"),withdrawn_at:z.iso.datetime({offset:true}).nullable() }).nullable(),
});

export async function RecurringConsent({gym,supabase}:{gym:string;supabase:AuthenticatedUser["supabase"]}) {
  const {data,error}=await supabase.rpc("read_synthetic_recurring_consent",{p_gym:gym});
  const parsed=result.safeParse(data);
  const ready=!error && parsed.success ? parsed.data : undefined;
  const term=ready?.term, consent=ready?.consent;
  const active=consent?.withdrawn_at===null ? consent : null;
  const choice=active ? {consent:active.id} : term ? {term:term.id} : null;
  return <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
    <PanelHeading title="Recurring billing simulation" detail="Test-only consent. No payment method is used and no charge is scheduled."
      icon={<CalendarClock aria-hidden="true" />} />
    {!ready ? <p role="status" className="text-sm text-muted-foreground">Simulation consent could not be loaded.</p> : <>
      <p className="text-sm font-semibold">{active ? "Simulation consent active" : consent ? "Simulation consent withdrawn" : "No simulation consent recorded"}</p>
      {active ? <p className="text-sm">Saved terms · {formatPlanPrice(active.amount_minor,active.currency,active.digits)} every {active.duration_months} month(s)</p>
        : term ? <p className="text-sm">{term.plan_name} · {formatPlanPrice(term.price_minor,term.currency,term.currency_minor_digits)} every {term.duration_months} month(s).
          Current term expires on {formatMembershipDate(term.ends_before)}.</p>
          : <p className="text-sm text-muted-foreground">An eligible current term is required.</p>}
      {choice ? <BillingForm action={saveRecurringConsent.bind(null,gym,choice)}
        label={active ? "Withdraw simulation consent" : "Record simulation consent"}>
        <label className="flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm focus-within:border-sage"><input className="size-4 shrink-0 accent-primary" type="checkbox" name="confirm" value="yes" required />
          {active ? "Confirm withdrawal of this simulation consent." : "I agree to use the terms shown above for local renewal simulations."}
        </label>
      </BillingForm> : null}
    </>}
  </Card>;
}
