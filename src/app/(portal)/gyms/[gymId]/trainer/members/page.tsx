import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { UsersRound } from "lucide-react";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalShell } from "@/components/portal/portal-shell";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { TrainerPageLoading } from "@/components/trainers/trainer-pages";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireGymRole } from "@/lib/auth/gym-access";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { trainerMemberHref,trainerPage,trainerSearch } from "@/lib/trainers/routes";
import { workoutsHref } from "@/lib/workouts/model";

export const metadata:Metadata={title:"Assigned members",robots:{index:false}};
type Props={params:Promise<{gymId:string}>; searchParams:Promise<Record<string,string|string[]|undefined>>};
const response=z.object({
  timezone_ready:z.boolean(),plans:z.array(z.object({id:z.uuid(),name:z.string()})).max(201),
  rows:z.array(z.object({id:z.uuid(),full_name:z.string(),member_number:z.string(),assigned_at:z.iso.datetime({offset:true}),
    plan_name:z.string().nullable(),ends_before:z.iso.date().nullable()})).max(21),
});
const control="min-h-11 min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

async function Content({params,searchParams}:Props) {
  await connection();
  const {gymId}=await params;
  const access=await requireGymRole(gymId,"trainer");
  if (access.kind!=="authorized") return <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
  const query=await searchParams;
  const id=access.membership.gymId;
  const base=`/gyms/${id}/trainer/members`;
  const search=trainerSearch(query.q);
  const plan=z.uuid().safeParse(query.plan);
  const expiry=query.expiry==="7" || query.expiry==="30" ? query.expiry : "";
  const page=Math.min(trainerPage(query.page),10000);
  const {data,error}=await access.supabase.rpc("trainer_membership_roster",{
    p_gym:id,p_plan:plan.success?plan.data:null,p_search:search,p_expiry:expiry?Number(expiry):null,p_page:page,
  });
  const result=response.safeParse(data);
  function pageHref(next:number) {
    const params=new URLSearchParams();
    if(search)params.set("q",search);
    if(plan.success)params.set("plan",plan.data);
    if(expiry)params.set("expiry",expiry);
    if(next>1)params.set("page",String(next));
    return params.size ? base+"?"+params : base;
  }
  return <PortalShell gymId={id} operational backHref={`/gyms/${id}/trainer`} backLabel="Trainer workspace">
    <OperationHeader gym={access.membership.gymName} title="Assigned members" emblem={<UsersRound aria-hidden="true"/>}
      detail="Find current assignments and check when an active plan ends." />
    <Card className="mt-5 rounded-2xl p-4 sm:p-6">
      {!error && result.success ? <>
        <form action={base} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)_auto]" role="search">
          <label className="grid gap-1.5 text-sm font-semibold">Name or member number<input name="q" defaultValue={search} maxLength={200} className={control}/></label>
          <label className="grid gap-1.5 text-sm font-semibold">Current plan<select name="plan" defaultValue={plan.success?plan.data:""} className={control}>
            <option value="">All plans</option>{result.data.plans.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
          </select></label>
          <label className="grid gap-1.5 text-sm font-semibold">Expiry<select name="expiry" defaultValue={expiry} className={control}>
            <option value="">Any date</option><option value="7">Within 7 days</option><option value="30">Within 30 days</option>
          </select></label>
          <Button type="submit" className="self-end">Apply filters</Button>
        </form>
        {!result.data.timezone_ready ? <p role="status" className="mt-4 text-sm text-muted-foreground">Membership date filters require a gym timezone.</p> : null}
        {result.data.rows.length ? <ul className="mt-4 divide-y divide-border">
          {result.data.rows.slice(0,20).map(member=><li className="flex flex-wrap items-center justify-between gap-2 py-3" key={member.id}>
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <Link href={trainerMemberHref(id,member.id)} className="font-bold text-sage-deep underline-offset-4 hover:underline" prefetch={false}>{member.full_name}</Link>
              <p className="text-muted-foreground">{member.member_number}{member.plan_name ? ` · ${member.plan_name}`:""}{member.ends_before ? ` · Ends before ${formatMembershipDate(member.ends_before)}`:""}</p>
            </div>
            <Button asChild size="sm" variant="secondary"><Link href={workoutsHref(id,"trainer",{view:"assignments",member:member.id})} prefetch={false}>Workouts</Link></Button>
          </li>)}
        </ul> : <p className="mt-5 text-sm text-muted-foreground" role="status">No current assignments match these filters.</p>}
        <nav aria-label="Assigned member pages" className="mt-4 flex flex-wrap gap-2">
          {page>1 ? <Button asChild variant="secondary"><Link href={pageHref(page-1)} prefetch={false}>Previous page</Link></Button> : null}
          {result.data.rows.length>20 && page<10000 ? <Button asChild variant="secondary"><Link href={pageHref(page+1)} prefetch={false}>Next page</Link></Button> : null}
          {page>1 || search || plan.success || expiry ? <Button asChild variant="ghost"><Link href={base} prefetch={false}>Clear filters</Link></Button> : null}
        </nav>
      </> : <p className="text-sm text-muted-foreground" role="status">Membership filters are currently unavailable. Use the Trainer workspace to see your current assignments.</p>}
    </Card>
  </PortalShell>;
}

export default function Page(props:Props) {
  return <Suspense fallback={<TrainerPageLoading />}><Content {...props}/></Suspense>;
}
