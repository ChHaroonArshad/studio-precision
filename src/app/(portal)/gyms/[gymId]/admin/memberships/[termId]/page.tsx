import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { OperationHeader } from "@/components/operations/page-header";
import { TermAllocations } from "@/components/memberships/term-allocations";
import { MembershipAccessForm } from "@/components/memberships/access-form";
import { MembershipAccessHistory } from "@/components/memberships/access-history";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref } from "@/config/portals";
import { readAttendanceClock } from "@/lib/attendance/read";
import { requireGymRole } from "@/lib/auth/gym-access";
import { billingHref } from "@/lib/billing/model";
import { memberProfileHref, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate, termLifecycleActions, termStatus } from "@/lib/memberships/dates";
import { readPurchasedBenefits } from "@/lib/memberships/member-dashboard";
import { readMembershipTerm } from "@/lib/memberships/read";
import { membershipRegisterSearch } from "@/lib/memberships/register-navigation";
import { saveMembershipAccess } from "./actions";

export const metadata: Metadata = { title: "Membership term", robots: { index: false } };
type Props = { params: Promise<{ gymId: string; termId: string }>; searchParams: Promise<DirectorySearchParams> };

async function Detail({ params, searchParams }: Props) {
  await connection();
  const { gymId, termId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  if (!z.uuid().safeParse(termId).success) notFound();
  const { gymId: gym, gymName } = access.membership;
  const register = gymPortalHref(gym, "gym_admin")+"/memberships";
  const query = await searchParams;
  const registerSearch = membershipRegisterSearch(query);
  const [result, clock] = await Promise.all([
    readMembershipTerm(access.supabase,gym,termId.toLowerCase()),
    readAttendanceClock(access.supabase,gym),
  ]);
  if (result.kind === "missing") notFound();
  if (result.kind !== "ready") return <PortalShell gymId={gym} backHref={register+registerSearch} backLabel="Membership register" operational>
    <p role="status" className="mt-5">Membership term could not be loaded. Try again shortly.</p>
  </PortalShell>;
  const { term, balance } = result;
  const status=clock.kind==="ready"?termStatus(clock.today,term.starts_on,term.ends_before,term.access_state):null;
  const accessPage=typeof query.accessPage==="string"&&/^[1-9]\d{0,4}$/.test(query.accessPage)?Math.min(10000,Number(query.accessPage)):1;
  const pageValue=query.allocationsPage;
  const page=typeof pageValue==="string" && /^[1-9]\d{0,4}$/.test(pageValue)?Math.min(10000,Number(pageValue)):1;
  const benefits=await readPurchasedBenefits(access.supabase,gym,term.member.id,[term.id]);
  const purchased=benefits?.get(term.id);
  const money = (value: string) => formatPlanPrice(value,term.currency,term.currency_minor_digits);
  return <PortalShell gymId={gym} backHref={register+registerSearch} backLabel="Membership register" operational>
    <OperationHeader compact gym={gymName} title={term.plan_name} detail={term.member.full_name+" · "+term.member.member_number} emblem={<Ticket />} />
    <div className="mt-5 grid gap-4 md:grid-cols-2">
      <Card className="min-w-0 space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-extrabold">Stored term</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-xs font-bold">Start date</dt><dd><time dateTime={term.starts_on}>{formatMembershipDate(term.starts_on)}</time></dd></div>
          <div><dt className="text-xs font-bold">Expiry (exclusive)</dt><dd><time dateTime={term.ends_before}>{formatMembershipDate(term.ends_before)}</time></dd></div>
          <div><dt className="text-xs font-bold">Duration</dt><dd>{term.duration_months} {term.duration_months===1 ? "month" : "months"}</dd></div>
          <div><dt className="text-xs font-bold">Plan price</dt><dd>{money(term.price_minor)}</dd></div>
          <div><dt className="text-xs font-bold">Status</dt><dd>{status??"Timezone unavailable"}</dd></div>
          <div><dt className="text-xs font-bold">Renewal chain</dt><dd className="flex flex-wrap gap-2">
            {term.previous_id ? <Link href={register+"/"+term.previous_id+registerSearch} prefetch={false} className="underline">Previous term</Link> : "Initial term"}
            {result.nextId && <Link href={register+"/"+result.nextId+registerSearch} prefetch={false} className="underline">Next term</Link>}
          </dd></div>
        </dl>
        <Button variant="secondary" asChild><Link href={memberProfileHref(gym,term.member.id)+"#memberships"} prefetch={false}>Member history and renewals</Link></Button>
      </Card>
      <Card className="min-w-0 space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-extrabold">Billing allocation</h2>
        {!balance ? <p role="status">The term balance could not be loaded.</p> : !balance.recognized ? <p>No billable obligation has been recorded for this term.</p> :
          <dl className="grid gap-3 sm:grid-cols-3">
            <div><dt className="text-xs font-bold">Billed</dt><dd className="break-words">{money(balance.due_minor)}</dd></div>
            <div><dt className="text-xs font-bold">Paid after reversals</dt><dd className="break-words">{money(balance.paid_minor)}</dd></div>
            <div><dt className="text-xs font-bold">Outstanding</dt><dd className="break-words">{money(balance.outstanding_minor)}</dd></div>
          </dl>}
        <Button variant="secondary" asChild><Link href={billingHref(gym,"gym_admin",{q:term.member.member_number,view:"ledger"})} prefetch={false}>Member payment history</Link></Button>
      </Card>
    </div>
    {status&&term.access_revision!==undefined&&clock.kind==="ready"?<>
      <Card className="mt-4 space-y-3 p-4 sm:p-5">
        <h2 className="text-lg font-extrabold">Membership access</h2>
        <p className="text-sm text-muted-foreground">Access changes apply immediately. Original dates, payment records and outstanding balances are preserved.</p>
        <MembershipAccessForm action={saveMembershipAccess.bind(null,gym,term.id,term.member.id)}
          options={termLifecycleActions(status)} revision={term.access_revision}/>
      </Card>
      <Suspense fallback={<p className="mt-4 text-sm" role="status">Loading access history…</p>}>
        <MembershipAccessHistory supabase={access.supabase} gym={gym} term={term.id} page={accessPage}
          href={register+"/"+term.id+registerSearch} timezone={clock.timezone}/>
      </Suspense>
    </>:null}
    <Card className="mt-4 space-y-2 p-4 sm:p-5">
      <h2 className="text-lg font-extrabold">Purchased benefits</h2>
      {benefits===null ? <p role="status" className="text-sm">Purchased benefits could not be loaded.</p> :
        !purchased ? <p className="text-sm text-muted-foreground">No benefits snapshot is available for this term.</p> :
        purchased.length ? <ul className="list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">
          {purchased.map((item,index)=><li key={index}>{item}</li>)}
        </ul> : <p className="text-sm text-muted-foreground">No benefits were listed when this term was recorded.</p>}
    </Card>
    <Suspense fallback={<p className="mt-4 text-sm" role="status">Loading payment allocations…</p>}>
      <TermAllocations supabase={access.supabase} gym={gym} termId={term.id} href={register+"/"+term.id+registerSearch} page={page} />
    </Suspense>
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<p role="status" className="p-5 text-sm">Loading membership term…</p>}><Detail {...props} /></Suspense>;
}
