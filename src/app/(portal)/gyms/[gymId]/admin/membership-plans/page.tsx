import type { Metadata } from "next";
import Link from "next/link";
import { ListChecks, Plus } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { CreatePlanForm, PlanStatusForm } from "@/components/membership-plans/plan-forms";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { cataloguePage, formatPlanPrice, membershipPlansHref } from "@/lib/membership-plans/catalogue";
import { readPlanCurrency, readPlanPage } from "@/lib/membership-plans/read";
import { changeMembershipPlanStatus, createMembershipPlan } from "./actions";

export const metadata: Metadata = { title: "Membership Plans", robots: { index: false } };

type PageProps = {
  params: Promise<{ gymId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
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
  const [catalogue, currency] = await Promise.all([
    readPlanPage(access.supabase, authorizedGym, page),
    readPlanCurrency(access.supabase, authorizedGym),
  ]);

  return (
    <PortalShell backHref={adminHref} backLabel="Gym Admin">
      <header className="mt-5 flex flex-wrap items-end justify-between gap-5 border-b border-border pb-6">
        <div className="flex min-w-0 items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-sage-soft text-sage-deep">
            <ListChecks aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="type-label break-words text-sage-deep">{gymName}</p>
            <h1 className="mt-1 type-section-title text-foreground">Membership Plans</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Set the terms for memberships your gym can offer.</p>
          </div>
        </div>
        {catalogue.kind === "ready" && currency.kind === "ready" ? (
          <Button asChild variant="secondary"><a href="#new-plan"><Plus aria-hidden="true" /> New plan</a></Button>
        ) : null}
      </header>
      {catalogue.kind !== "ready" ? (
        <Card className="mt-6 space-y-3 p-5 sm:p-7" role="status">
          <h2 className="text-base font-bold">{catalogue.kind === "pending" ? "Catalogue activation pending" : "Catalogue could not be loaded"}</h2>
          <p className="text-sm text-muted-foreground">{catalogue.kind === "pending"
            ? "Membership Plans will be available once this environment has the required database access."
            : "Reload the catalogue to try again."}</p>
          <Button asChild variant="secondary"><a href={currentHref}>Reload catalogue</a></Button>
        </Card>
      ) : (
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <section aria-labelledby="catalogue-title" className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="type-section-title" id="catalogue-title">Catalogue</h2>
              {currency.kind === "ready" ? <Badge variant="sage">Gym currency · {currency.code}</Badge> : null}
            </div>
            {catalogue.plans.length ? (
              <ul className="space-y-3">
                {catalogue.plans.map((plan) => (
                  <li key={plan.id}>
                    <Card className="space-y-4 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="break-words text-base font-bold">{plan.name}</h3>
                          <p className="mt-1 text-sm text-muted-foreground">{plan.duration_months} {plan.duration_months === 1 ? "month" : "months"}</p>
                        </div>
                        <p className="type-number text-lg font-bold text-foreground">{formatPlanPrice(plan.price_minor, plan.currency, plan.currency_minor_digits)}</p>
                      </div>
                      {plan.description ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{plan.description}</p> : null}
                      <div className="flex flex-wrap items-start justify-between gap-3 border-t border-border pt-4">
                        <Badge variant={plan.status === "active" ? "sage" : "neutral"}>{plan.status === "active" ? "Active" : "Inactive"}</Badge>
                        <PlanStatusForm action={changeMembershipPlanStatus.bind(null, authorizedGym, plan.id, plan.status, plan.updated_at)}
                          name={plan.name} permalink={currentHref} status={plan.status} />
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            ) : (
              <Card className="space-y-2 p-5 sm:p-7">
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
            <Card className="space-y-4 p-5 sm:p-7">
              <div>
                <h2 className="type-section-title" id="create-plan-title">Create a plan</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Price, currency, and duration are fixed once saved.</p>
              </div>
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
