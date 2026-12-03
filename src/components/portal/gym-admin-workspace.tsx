import "server-only";

import { Activity, Apple, Bell, BriefcaseBusiness, Building2, CalendarDays, ChartNoAxesCombined, CreditCard, Dumbbell, ListChecks, Palette, ScanLine, Settings2, UserRoundCheck, UsersRound } from "lucide-react";
import { Suspense } from "react";

import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { WorkspaceLink } from "@/components/portal/workspace-link";
import { gymPortalHref } from "@/config/portals";
import { attendanceHref } from "@/lib/attendance/filters";
import { readAttendanceClock } from "@/lib/attendance/read";
import { classesHref } from "@/lib/classes/model";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { billingHref } from "@/lib/billing/model";
import { crmHref } from "@/lib/crm/model";
import { gymSettingsHref } from "@/lib/gyms/settings";
import { brandingHref } from "@/lib/gyms/branding";
import { membersDirectoryHref } from "@/lib/members/directory-filters";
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

async function WorkspaceOverview({ supabase, gymId, clock }: { supabase: Supabase; gymId: string; clock: GymClock }) {
  const [members, plans, today] = await Promise.all([
    readCount(supabase.from("members").select("id", { count: "exact", head: true }).eq("gym_id", gymId)),
    readCount(supabase.from("membership_plans").select("id", { count: "exact", head: true }).eq("gym_id", gymId).eq("status", "active")),
    clock.then((result) => result.kind === "ready" ? readCount(supabase.from("attendance")
      .select("attendance_date", { count: "exact", head: true }).eq("gym_id", gymId).eq("attendance_date", result.today)) : null),
  ]);
  const metrics = [
    { label: "Today’s check-ins", count: today, icon: ScanLine },
    { label: "Total members", count: members, icon: UsersRound },
    { label: "Active plans", count: plans, icon: ListChecks },
  ].flatMap(({ label, count, icon }) => count === null ? [] : [{ label, count, icon }]);
  if (!metrics.length) return null;
  const numbers = new Intl.NumberFormat("en");

  return (
    <section aria-labelledby="workspace-overview">
      <OperationReveal>
        <h2 id="workspace-overview" className="text-lg font-extrabold tracking-tight text-foreground sm:text-xl">At a glance</h2>
        <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-2.5 sm:gap-3">
          {metrics.map(({ label, count, icon: Icon }) => (
            <div key={label} className="relative min-w-0 rounded-xl border border-border bg-surface-raised px-3 py-3 shadow-soft sm:pr-4 sm:pl-[4rem]">
              <dt className="min-h-[2.5em] text-xs font-bold leading-tight text-muted-foreground sm:min-h-0 sm:text-sm">
                <span aria-hidden="true" className="absolute top-1/2 left-4 hidden size-9 -translate-y-1/2 place-items-center rounded-lg bg-sage-soft text-sage-deep sm:grid">
                  <Icon className="size-4" />
                </span>
                {label}
              </dt>
              <dd className="mt-0.5 text-xl leading-tight font-extrabold tracking-tight text-foreground tabular-nums sm:text-2xl">{numbers.format(count)}</dd>
            </div>
          ))}
        </dl>
      </OperationReveal>
    </section>
  );
}

export function GymAdminWorkspace({ membership, supabase }: { membership: GymMembership; supabase: Supabase }) {
  const { gymId, gymName } = membership;
  const clock = readAttendanceClock(supabase, gymId);
  const links = [
    { title: "Attendance", description: "Check in members and review daily visits.", href: attendanceHref(gymId), icon: ScanLine },
    { title: "Members Directory", description: "Find member profiles and manage membership terms.", href: membersDirectoryHref(gymId), icon: UsersRound },
    { title: "Leads & referrals", description: "Manage enquiries, trial visits, follow-ups, and referrals.", href: crmHref(gymId), icon: BriefcaseBusiness },
    { title: "Retention insights", description: "Review recorded engagement, upcoming renewals, and workload.", href: retentionHref(gymId), icon: Activity },
    { title: "Membership Plans", description: "Manage the plans available for new memberships.", href: membershipPlansHref(gymId), icon: ListChecks, gold: true },
    { title: "Gym Settings", description: "Manage the gym name, timezone, currency, and opening hours.", href: gymSettingsHref(gymId), icon: Settings2 },
    { title: "Gym branding", description: "Preview and update your gym’s workspace identity.", href: brandingHref(gymId), icon: Palette },
    { title: "Trainers", description: "Review trainer access and manage member assignments.", href: trainerRosterHref(gymId), icon: UserRoundCheck },
    { title: "Workouts", description: "Manage the exercise library and review training progress.", href: workoutsHref(gymId,"gym_admin"), icon: Dumbbell },
    { title: "Class schedule", description: "Publish classes, manage availability, and review rosters.", href: classesHref(gymId,"gym_admin"), icon: CalendarDays },
    { title: "Payments", description: "Record offline payments and review membership balances.", href: billingHref(gymId,"gym_admin"), icon: CreditCard, gold: true },
    { title: "Reports", description: "Review membership, activity, and recorded collections.", href: reportsHref(gymId), icon: ChartNoAxesCombined },
    { title: "Notifications", description: "Review your inbox, delivery history, and reminder rules.", href: gymPortalHref(gymId, "gym_admin") + "/notifications", icon: Bell },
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

        <Suspense fallback={null}><WorkspaceOverview supabase={supabase} gymId={gymId} clock={clock} /></Suspense>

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
      </div>
    </PortalShell>
  );
}
