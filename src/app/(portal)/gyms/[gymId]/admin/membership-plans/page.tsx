import type { Metadata } from "next";
import Link from "next/link";
import { CalendarRange, ListChecks, Plus, TicketPlus } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { CreatePlanForm, PlanStatusForm } from "@/components/membership-plans/plan-forms";
import { PlanPresentationForm } from "@/components/membership-plans/plan-presentation-form";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MotionSurface } from "@/components/ui/motion-surface";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { cataloguePage, formatPlanPrice, membershipPlansHref } from "@/lib/membership-plans/catalogue";
import { readPlanCurrency, readPlanPage } from "@/lib/membership-plans/read";
import { changeMembershipPlanStatus, createMembershipPlan,editMembershipPlan } from "./actions";

export const metadata: Metadata = { title: "Membership Plans", robots: { index: false } };

type PageProps = {
  params: Promise<{ gymId: string }>;
  searchParams: Promise<{ page?: string | string[];edit?:string }>;
};

async function Catalogue({ params, searchParams }: PageProps) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;

  const { gymId: authorizedGym, gymName } = access.membership;
  const adminHref = gymPortalHref(authorizedGym, "gym_admin");
  const settingsHref = gymSettingsHref(authorizedGym);
  const page = cataloguePage(query.page);
  const currentHref = membershipPlansHref(authorizedGym, page);
  const editId=z.uuid().safeParse(query.edit);
  const editHref=(id:string)=>currentHref+(page>1?"&":"?")+"edit="+id;
  const [catalogue, currency] = await Promise.all([
    readPlanPage(access.supabase, authorizedGym, page),
    readPlanCurrency(access.supabase, authorizedGym),
  ]);
  const editable=editId.success && catalogue.kind==="ready" ? catalogue.plans.find(plan=>plan.id===editId.data) : undefined;

  return (
    <PortalShell gymId={authorizedGym} backHref={adminHref} backLabel="Gym Admin" operational>
      <OperationHeader gym={gymName} title="Membership Plans" emblem={<ListChecks />}
        detail="Set prices and durations for the memberships your gym offers."
        actions={catalogue.kind === "ready" && currency.kind === "ready" ? <Button asChild variant="secondary" size="lg"><a href="#new-plan"><Plus aria-hidden="true" />New plan</a></Button> : undefined} />
      {editId.success ? <Card className="mt-5 space-y-4 rounded-2xl p-4 sm:p-6" id="edit-plan">
        <PanelHeading title="Edit plan details" detail="Edit the catalogue name and description. Purchased terms retain their original plan name." icon={<ListChecks aria-hidden="true"/>} />
        {editable ? <PlanPresentationForm key={editable.id} action={editMembershipPlan.bind(null,authorizedGym,editable.id,editable.updated_at)}
          initial={{name:editable.name,description:editable.description??""}}
          permalink={editHref(editable.id)} back={currentHref} />
          : <p role="status" className="text-sm text-muted-foreground">Plan editing is currently unavailable. Return to the catalogue and choose an available plan.</p>}
      </Card> : null}
      {catalogue.kind !== "ready" ? (
        <Card className="mt-6 space-y-3 rounded-2xl p-5 sm:p-7" role="status">
          <h2 className="text-base font-bold">{catalogue.kind === "pending" ? "Catalogue activation pending" : "Catalogue could not be loaded"}</h2>
          <p className="text-sm text-muted-foreground">{catalogue.kind === "pending"
            ? "Membership Plans will be available once this environment has the required database access."
            : "Reload the catalogue to try again."}</p>
          <Button asChild variant="secondary"><a href={currentHref}>Reload catalogue</a></Button>
        </Card>
      ) : (
        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          <section aria-labelledby="catalogue-title" className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold tracking-tight" id="catalogue-title">Catalogue</h2>
              {currency.kind === "ready" ? <Badge className="rounded-full" variant="gold">Gym currency · {currency.code}</Badge> : null}
            </div>
            {catalogue.plans.length ? (
              <ul className="grid gap-4 sm:grid-cols-2">
                {catalogue.plans.map((plan, index) => (
                  <li key={plan.id}>
                    <OperationReveal className="h-full" delay={Math.min(index, 4) * 0.055}>
                    <MotionSurface className="h-full rounded-2xl" press>
                    <Card className="motion-control flex h-full min-w-0 flex-col overflow-hidden rounded-2xl transition-[border-color,box-shadow] hover:border-sage/35 hover:shadow-lifted focus-within:border-sage/45">
                      <div className={plan.status === "active" ? "border-b border-sage/15 bg-[#eaf0e7] px-4 py-4 sm:px-5" : "border-b border-border bg-[#f0ebe0] px-4 py-4 sm:px-5"}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="min-w-0 flex-1 text-sm leading-snug font-extrabold [overflow-wrap:anywhere] sm:text-base">{plan.name}</h3>
                          <Badge className="rounded-full bg-surface-raised" variant={plan.status === "active" ? "sage" : "neutral"}>
                            <span aria-hidden="true" className={plan.status === "active" ? "size-1.5 rounded-full bg-sage-deep" : "size-1.5 rounded-full border border-current"} />
                            {plan.status === "active" ? "Active" : "Inactive"}
                          </Badge>
                        </div>
                        <p className="type-number mt-3 text-[clamp(1.5rem,2.2vw,2.1rem)] leading-tight font-extrabold tracking-[-0.03em] text-sage-deep [overflow-wrap:anywhere]">{formatPlanPrice(plan.price_minor, plan.currency, plan.currency_minor_digits)}</p>
                        <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><CalendarRange aria-hidden="true" className="size-4 shrink-0" />{plan.duration_months} {plan.duration_months === 1 ? "month" : "months"}</p>
                      </div>
                      {plan.description ? <p className="px-4 pt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground sm:px-5">{plan.description}</p> : null}
                      <div className="mt-auto px-4 pt-4 pb-4 sm:px-5">
                        <Button asChild size="sm" variant="ghost" className="mb-2"><Link href={editHref(plan.id)+"#edit-plan"} prefetch={false}>Edit details</Link></Button>
                        <PlanStatusForm action={changeMembershipPlanStatus.bind(null, authorizedGym, plan.id, plan.status, plan.updated_at)}
                          name={plan.name} permalink={currentHref} status={plan.status} />
                      </div>
                    </Card>
                    </MotionSurface>
                    </OperationReveal>
                  </li>
                ))}
              </ul>
            ) : (
              <Card className="space-y-2 rounded-2xl border-dashed p-5 sm:p-7">
                <h3 className="font-bold">{page === 1 ? "No plans yet" : "No plans on this page"}</h3>
                <p className="text-sm text-muted-foreground">{page === 1 ? "Create a plan to start your membership catalogue." : "Return to the first page to see the catalogue."}</p>
              </Card>
            )}
            {page > 1 || catalogue.hasNext ? (
              <nav aria-label="Plan catalogue pages" className="mt-4 flex flex-wrap items-center gap-2">
                {page > 1 ? <Button asChild variant="secondary"><Link href={membershipPlansHref(authorizedGym, catalogue.plans.length ? page - 1 : 1)} prefetch={false}>
                  {catalogue.plans.length ? "Previous page" : "First page"}
                </Link></Button> : null}
                <span className="text-sm text-muted-foreground">Page {page}</span>
                {catalogue.hasNext ? <Button asChild variant="secondary"><Link href={membershipPlansHref(authorizedGym, page + 1)} prefetch={false}>Next page</Link></Button> : null}
              </nav>
            ) : null}
          </section>

          <section aria-labelledby="create-plan-title" className="min-w-0 scroll-mt-6" id="new-plan" tabIndex={-1}>
            <OperationReveal delay={0.11}>
            <Card className="space-y-4 rounded-2xl p-4 sm:p-6">
              <PanelHeading title="Create a plan" id="create-plan-title" icon={<TicketPlus aria-hidden="true" />} detail="Price, currency, and duration are fixed once saved." />
              {currency.kind === "ready" ? (
                <CreatePlanForm action={createMembershipPlan.bind(null, authorizedGym)} currency={currency.code}
                  digits={currency.digits} permalink={currentHref} />
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">{currency.kind === "unconfigured"
                    ? "Set your gym currency before creating a membership plan."
                    : "The gym currency could not be loaded. Reload before creating a plan."}</p>
                  <Button asChild variant="secondary">
                    {currency.kind === "unconfigured" ? <Link href={settingsHref} prefetch={false}>Open Gym Settings</Link> : <a href={currentHref}>Reload catalogue</a>}
                  </Button>
                </div>
              )}
            </Card>
            </OperationReveal>
          </section>
        </div>
      )}
    </PortalShell>
  );
}

export default function MembershipPlansPage(props: PageProps) {
  return (
    <Suspense fallback={<main aria-busy="true" className="mx-auto max-w-5xl space-y-5 p-5 sm:p-8">
      <p className="text-sm font-semibold text-muted-foreground" role="status">Loading Membership Plans…</p>
      <Skeleton className="h-28 rounded-lg motion-reduce:animate-none" />
      <Skeleton className="h-52 rounded-lg motion-reduce:animate-none" />
    </main>}>
      <Catalogue {...props} />
    </Suspense>
  );
}
