import { CalendarClock } from "lucide-react";
import { z } from "zod";
import { saveRecurringConsent } from "@/app/(portal)/gyms/[gymId]/[portal]/billing/online/recurring-actions";
import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { BillingForm } from "./billing-form";

const money=z.string().regex(/^[1-9][0-9]{0,11}$/);
const currency=z.string().regex(/^[A-Z]{3}$/);
const digits=z.number().int().min(0).max(3);
const months=z.number().int().min(1).max(60);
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
      {choice ? <BillingForm key={active?.id ?? term?.id} action={saveRecurringConsent.bind(null,gym,choice)}
        label={active ? "Withdraw simulation consent" : "Record simulation consent"}>
        <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-primary" type="checkbox" name="confirm" value="yes" required />
          {active ? "Confirm withdrawal of this simulation consent." : "I agree to use the terms shown above for local renewal simulations."}
        </label>
      </BillingForm> : null}
    </>}
  </Card>;
}
