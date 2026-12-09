import "server-only";

import { Activity, Apple, Bell, BriefcaseBusiness, Building2, CalendarDays, ChartNoAxesCombined, CreditCard, Dumbbell, ListChecks, Palette, ScanLine, Settings2, UserRoundCheck, UsersRound } from "lucide-react";
import { Suspense } from "react";
import Link from "next/link";
import { z } from "zod";

import { OperationReveal } from "@/components/operations/reveal";
import { DashboardPeriod,TodayLog } from "@/components/portal/gym-admin-activity";
import { PortalShell } from "@/components/portal/portal-shell";
import { WorkspaceLink } from "@/components/portal/workspace-link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { attendanceHref } from "@/lib/attendance/filters";
import { readAdminAttendance,readAttendanceClock } from "@/lib/attendance/read";
import { classesHref } from "@/lib/classes/model";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { billingHref } from "@/lib/billing/model";
import { crmHref } from "@/lib/crm/model";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { brandingHref } from "@/lib/gyms/branding";
import { memberProfileHref, membersDirectoryHref } from "@/lib/members/directory-filters";
import { membershipPlansHref } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { studioMotion } from "@/lib/motion";
import { reportsHref } from "@/lib/reports/model";
import { retentionHref } from "@/lib/retention/model";
import { trainerRosterHref } from "@/lib/trainers/routes";
import { workoutsHref } from "@/lib/workouts/model";

type Supabase = AuthenticatedUser["supabase"];
type GymClock = ReturnType<typeof readAttendanceClock>;

async function readCount(query: PromiseLike<{ count: number | null; error: unknown }>) {
  try {
    const { count, error } = await query;
    return !error && count !== null && Number.isSafeInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
}

async function GymLocalDate({ clock }: { clock: GymClock }) {
  const result = await clock;
  if (result.kind !== "ready") return null;
  return (
    <div className="inline-flex w-fit items-center gap-2.5 rounded-xl border border-white/20 bg-white/8 px-3 py-2.5 text-sm text-white">
      <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-[#f3e2bd]" />
      <div>
        <p className="text-xs font-semibold text-[#f3e2bd]">Gym-local date</p>
        <time className="font-bold tabular-nums" dateTime={result.today}>{formatMembershipDate(result.today)}</time>
      </div>
    </div>
  );
}

async function WorkspaceOverview({ supabase, gymId, attendance }: { supabase: Supabase; gymId: string;
  attendance:Promise<Awaited<ReturnType<typeof readAdminAttendance>>|null> }) {
  const aggregateShape = z.object({
    active_trainers: z.number().int().nonnegative(),
    active_members: z.number().int().nonnegative().optional(),
    active_memberships: z.number().int().nonnegative().nullable(),
    expiring_memberships: z.number().int().nonnegative().nullable(),
    expired_memberships: z.number().int().nonnegative().nullish(),
    expiring_soon:z.array(z.object({id:z.uuid(),full_name:z.string(),plan_name:z.string(),ends_before:z.iso.date()})).max(5).optional(),
    registered_this_month: z.number().int().nonnegative().nullish(),
    recent_registrations: z.array(z.object({id:z.uuid(),full_name:z.string(),member_number:z.string(),
      created_at:z.iso.datetime({offset:true})})).max(5).optional(),
    popular_plans: z.array(z.object({plan_name:z.string(),members:z.number().int().positive()})).max(5).optional(),
  });
  const aggregate = async () => {
    try {
      const {data,error}=await supabase.rpc("admin_member_overview",{p_gym:gymId},{get:true});
      const parsed=aggregateShape.safeParse(data);
      return !error&&parsed.success?parsed.data:null;
    } catch {
      return null;
    }
  };
  const [members, plans, today, membership] = await Promise.all([
    readCount(supabase.from("members").select("id", { count: "exact", head: true }).eq("gym_id", gymId).neq("status","archived")),
    readCount(supabase.from("membership_plans").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("status", "active")),
    attendance.then(result=>result?.kind==="ready"?result.todayCount:null),
    aggregate(),
  ]);
  const metrics = [
    { label: "Today’s check-ins", count: today, icon: ScanLine },
    { label: "Total members", count: members, icon: UsersRound },
    { label: "Active plans", count: plans, icon: ListChecks },
    { label: "Active member records", count: membership?.active_members??null, icon: UsersRound },
    { label: "Members with active terms", count: membership?.active_memberships??null, icon: UserRoundCheck },
    { label: "Expired memberships", count: membership?.expired_memberships??null, icon: CalendarDays },
    { label: "Expiring in 14 days", count: membership?.expiring_memberships??null, icon: CalendarDays },
    { label: "Active trainers", count: membership?.active_trainers??null, icon: UsersRound },
    { label: "New members this month", count: membership?.registered_this_month??null, icon: UsersRound },
  ].flatMap(({ label, count, icon }) => count === null ? [] : [{ label, count, icon }]);
  if (!metrics.length) return null;
  const numbers = new Intl.NumberFormat("en");

  return (
    <section aria-labelledby="workspace-overview">
      <OperationReveal>
        <h2 id="workspace-overview" className="text-lg font-extrabold tracking-tight text-foreground sm:text-xl">Current snapshot</h2>
        <dl className="mt-3 grid grid-cols-2 gap-2.5 min-[375px]:grid-cols-3 sm:gap-3 md:grid-cols-4 xl:grid-cols-5">
          {metrics.map(({ label, count, icon: Icon }) => (
            <div key={label} className="relative min-w-0 rounded-xl border border-border bg-surface-raised px-3 py-3 shadow-soft sm:pr-4 sm:pl-[4rem]">
              <dt className="min-h-[2.5em] text-xs font-bold leading-tight text-muted-foreground [overflow-wrap:anywhere] sm:min-h-0 sm:text-sm">
                <span aria-hidden="true" className="absolute top-1/2 left-4 hidden size-9 -translate-y-1/2 place-items-center rounded-lg bg-sage-soft text-sage-deep sm:grid">
                  <Icon className="size-4" />
                </span>
                {label}
              </dt>
              <dd data-workspace-metric={label} className="mt-0.5 text-xl leading-tight font-extrabold tracking-tight text-foreground tabular-nums sm:text-2xl">{numbers.format(count)}</dd>
            </div>
          ))}
        </dl>
        {membership?.recent_registrations || membership?.popular_plans || membership?.expiring_soon ? <div className="mt-4 grid gap-3 lg:grid-cols-3">
          {membership.recent_registrations ? <div className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 shadow-soft">
            <h3 className="text-sm font-extrabold">Recent registrations</h3>
            {membership.recent_registrations.length ? <ul className="mt-2 divide-y divide-border">
              {membership.recent_registrations.map(member => <li className="flex flex-wrap items-baseline justify-between gap-1 py-2 text-sm" key={member.id}>
                <Link href={memberProfileHref(gymId,member.id)} prefetch={false}
                  className="rounded-sm font-bold text-sage-deep [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
                  {member.full_name}
                </Link>
                <span className="text-xs text-muted-foreground">{member.member_number}</span>
              </li>)}
            </ul> : <p className="mt-2 text-sm text-muted-foreground">No member records yet.</p>}
          </div> : null}
          {membership.expiring_soon ? <div className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 shadow-soft">
            <h3 className="text-sm font-extrabold">Memberships expiring soon</h3>
            {membership.expiring_soon.length?<ul className="mt-2 divide-y divide-border">
              {membership.expiring_soon.map(term=><li className="space-y-1 py-2 text-sm" key={term.id}>
                <Link prefetch={false} className="rounded-sm font-bold underline underline-offset-4 focus-visible:outline-2 [overflow-wrap:anywhere]"
                  href={gymPortalHref(gymId,"gym_admin")+"/memberships/"+term.id}>{term.full_name}</Link>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{term.plan_name} · {formatMembershipDate(term.ends_before)}</p>
              </li>)}
            </ul>:<p className="mt-2 text-sm text-muted-foreground">No current terms expiring in 14 days.</p>}
          </div>:null}
          {membership.popular_plans ? <div className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 shadow-soft">
            <h3 className="text-sm font-extrabold">Most-used current plans</h3>
            {membership.popular_plans.length ? <ul className="mt-2 divide-y divide-border">
              {membership.popular_plans.map(plan=>{
                const total=membership.active_memberships??0;
                const share=total?Math.min(100,plan.members/total*100):0;
                return <li className="space-y-1.5 py-2 text-sm" key={plan.plan_name}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{plan.plan_name}</span>
                    <span className="shrink-0 font-bold tabular-nums">{numbers.format(plan.members)} {plan.members===1?"member":"members"}</span>
                  </div>
                  {total?<div aria-hidden="true" className="h-1.5 rounded-full bg-surface-muted">
                    <div className="h-full rounded-full bg-sage-deep" style={{width:share+"%"}} />
                  </div>:null}
                </li>;
              })}
            </ul> : <p className="mt-2 text-sm text-muted-foreground">No current terms to show.</p>}
          </div> : null}
        </div> : null}
      </OperationReveal>
    </section>
  );
}

export function GymAdminWorkspace({ membership, supabase, from, to }: { membership: GymMembership; supabase: Supabase; from?:unknown;to?:unknown }) {
  const { gymId, gymName } = membership;
  const clock = readAttendanceClock(supabase, gymId);
  const attendance=clock.then(result=>result.kind==="ready"?readAdminAttendance(supabase,gymId,result.today,
    {date:result.today,search:"",lookup:"",page:1}):null);
  const links = [
    { title: "Attendance", description: "Check in members and review daily visits.", href: attendanceHref(gymId), icon: ScanLine },
    { title: "Members Directory", description: "Find member profiles and manage membership terms.", href: membersDirectoryHref(gymId), icon: UsersRound },
    { title: "Leads & referrals", description: "Manage enquiries, trial visits, follow-ups, and referrals.", href: crmHref(gymId), icon: BriefcaseBusiness },
    { title: "Retention insights", description: "Review recorded engagement, upcoming renewals, and workload.", href: retentionHref(gymId), icon: Activity },
    { title: "Membership Plans", description: "Manage the plans available for new memberships.", href: membershipPlansHref(gymId), icon: ListChecks, gold: true },
    { title: "Membership Register", description: "Find current, upcoming and expired membership terms.", href: gymPortalHref(gymId, "gym_admin") + "/memberships", icon: CalendarDays },
    { title: "Gym Settings", description: "Manage the gym name, timezone, currency, and opening hours.", href: gymSettingsHref(gymId), icon: Settings2 },
    { title: "Gym branding", description: "Preview and update your gym’s workspace identity.", href: brandingHref(gymId), icon: Palette },
    { title: "Trainers", description: "Review trainer access and manage member assignments.", href: trainerRosterHref(gymId), icon: UserRoundCheck },
    { title: "Workouts", description: "Manage the exercise library and review training progress.", href: workoutsHref(gymId,"gym_admin"), icon: Dumbbell },
    { title: "Class schedule", description: "Publish classes, manage availability, and review rosters.", href: classesHref(gymId,"gym_admin"), icon: CalendarDays },
    { title: "Payments", description: "Record offline payments and review membership balances.", href: billingHref(gymId,"gym_admin"), icon: CreditCard, gold: true },
    { title: "Reports", description: "Review membership, activity, and recorded collections.", href: reportsHref(gymId), icon: ChartNoAxesCombined },
    { title: "Notifications", description: "Review your inbox, delivery history, and reminder rules.", href: gymPortalHref(gymId, "gym_admin") + "/notifications", icon: Bell },
    { title: "Announcements", description: "Write and publish targeted in-app notices.", href: gymPortalHref(gymId, "gym_admin") + "/announcements", icon: Bell },
    { title: "Nutrition", description: "Maintain the food library and oversee meal plans.", href: gymPortalHref(gymId, "gym_admin") + "/nutrition", icon: Apple },
  ];

  return (
    <PortalShell operational gymId={gymId}>
      <div className="mt-3 space-y-6 sm:mt-4 sm:space-y-7">
        <OperationReveal>
          <header aria-labelledby="role-heading" className="relative isolate overflow-hidden rounded-2xl border border-[#293e33] bg-[#293f35] px-5 py-5 text-white shadow-soft sm:px-7 sm:py-6 lg:px-8">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,#4b685a_0%,transparent_73%)]" />
            <div aria-hidden="true" className="pointer-events-none absolute -top-32 -right-9 -z-10 size-72 rounded-full border border-[#eddbad]/20 shadow-[0_0_0_28px_#eddbad0c,0_0_0_56px_#eddbad08]" />
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
              <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                <span aria-hidden="true" className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border border-[#edd7a4]/35 bg-[#f4e3bd]/10 text-[#f4e3bd] sm:size-12">
                  <Building2 className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[0.7rem] font-extrabold tracking-[0.13em] text-[#f3e2bd] uppercase">Gym Admin workspace</p>
                  <h1 className="mt-1.5 text-[clamp(1.65rem,3.5vw,2.75rem)] leading-[1.12] font-bold tracking-[-0.036em] [overflow-wrap:anywhere]" id="role-heading">{gymName}</h1>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#f3f0e9]">Review today’s activity and find the tools you need to run your gym.</p>
                </div>
              </div>
              <Suspense fallback={null}><GymLocalDate clock={clock} /></Suspense>
            </div>
          </header>
        </OperationReveal>

        <nav className="flex flex-wrap gap-2" aria-label="Daily actions">
          <Button asChild><Link prefetch={false} href={membersDirectoryHref(gymId)+"?add=1#add-member"}>Add member</Link></Button>
          <Button asChild variant="secondary"><Link prefetch={false} href={membersDirectoryHref(gymId)}>Find member to assign a plan</Link></Button>
          <Button asChild variant="secondary"><Link prefetch={false} href={billingHref(gymId,"gym_admin")}>Record payment</Link></Button>
          <Button asChild variant="secondary"><Link prefetch={false} href={attendanceHref(gymId)}>Check in a member</Link></Button>
        </nav>
        <Suspense fallback={null}><WorkspaceOverview supabase={supabase} gymId={gymId} attendance={attendance} /></Suspense>
        <Suspense fallback={<Skeleton className="h-28 motion-reduce:animate-none" aria-label="Loading attendance" />}>
          <TodayLog gymId={gymId} attendance={attendance} />
        </Suspense>
        <nav aria-labelledby="workspace-navigation">
          <h2 id="workspace-navigation" className="text-lg font-extrabold tracking-tight text-foreground sm:text-xl">Quick access</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 sm:gap-4">
            {links.map(({ title, description, href, icon: Icon, gold }, index) => (
              <li key={href} className="min-w-0">
                {/* // MOTION: Stagger the cards using the shared operational reveal without delaying keyboard access. */}
                <OperationReveal className="h-full" delay={index * studioMotion.stagger}>
                  <WorkspaceLink href={href} title={title} description={description} icon={<Icon />} gold={gold} />
                </OperationReveal>
              </li>
            ))}
          </ul>
        </nav>
        <Suspense fallback={<Skeleton className="h-60 motion-reduce:animate-none" aria-label="Loading period activity" />}>
          <DashboardPeriod supabase={supabase} gymId={gymId} from={from} to={to} />
        </Suspense>
      </div>
    </PortalShell>
  );
}
