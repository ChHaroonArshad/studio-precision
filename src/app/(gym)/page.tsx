import { Clock3, CreditCard, ScanLine, UsersRound } from "lucide-react";

import { AttendanceSummary } from "@/components/dashboard/attendance-summary";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { ExpiringMemberships } from "@/components/dashboard/expiring-memberships";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { RevenueOverview } from "@/components/dashboard/revenue-overview";
import { StudioInsight } from "@/components/dashboard/studio-insight";
import { TodaySchedule } from "@/components/dashboard/today-schedule";
import { MotionSurface } from "@/components/ui/motion-surface";
import { Reveal } from "@/components/ui/reveal";

const metrics = [
  {
    label: "Active members",
    value: "1,248",
    detail: "from last month",
    trend: "+8.4%",
    icon: UsersRound,
    accent: "sage" as const,
    featured: true,
  },
  {
    label: "Collected revenue",
    value: "$48.2K",
    detail: "this month",
    trend: "+12.6%",
    icon: CreditCard,
    accent: "gold" as const,
  },
  {
    label: "Today's check-ins",
    value: "186",
    detail: "42 members inside",
    icon: ScanLine,
    accent: "neutral" as const,
  },
  {
    label: "Expiring soon",
    value: "24",
    detail: "within the next 7 days",
    icon: Clock3,
    accent: "gold" as const,
  },
] as const;

export default function DashboardPage() {
  return (
    <div className="space-y-10 pb-10">
      <Reveal>
        <DashboardHeader />
      </Reveal>

      <Reveal delay={0.08}>
        <section aria-labelledby="studio-pulse-heading">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="type-label text-sage-deep">Current position</p>
              <h2 className="type-section-title mt-1" id="studio-pulse-heading">
                Studio pulse
              </h2>
            </div>
            <p className="hidden text-sm text-muted-foreground sm:block">Updated moments ago</p>
          </div>
          <div className="grid gap-px overflow-hidden rounded-lg border border-border/90 bg-border shadow-soft sm:grid-cols-2 lg:grid-cols-[1.25fr_1fr_1fr_1fr]">
            {metrics.map((metric, index) => (
              <MotionSurface className="rounded-none" key={metric.label}>
                <MetricCard delay={0.12 + index * 0.06} {...metric} />
              </MotionSurface>
            ))}
          </div>
        </section>
      </Reveal>

      <Reveal delay={0.14}>
        <QuickActions />
      </Reveal>

      <section aria-label="Performance summary" className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Reveal delay={0.18}>
          <MotionSurface>
            <RevenueOverview />
          </MotionSurface>
        </Reveal>
        <Reveal delay={0.22}>
          <MotionSurface>
            <AttendanceSummary />
          </MotionSurface>
        </Reveal>
      </section>

      <section aria-label="Member and schedule overview" className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Reveal delay={0.24}>
          <MotionSurface>
            <ExpiringMemberships />
          </MotionSurface>
        </Reveal>
        <Reveal delay={0.28}>
          <MotionSurface>
            <TodaySchedule />
          </MotionSurface>
        </Reveal>
      </section>

      <section aria-label="Recent activity" className="grid gap-5 xl:grid-cols-[1fr_2.05fr]">
        <Reveal delay={0.3}>
          <MotionSurface>
            <RecentActivity />
          </MotionSurface>
        </Reveal>
        <Reveal delay={0.34}>
          <MotionSurface>
            <StudioInsight />
          </MotionSurface>
        </Reveal>
      </section>
    </div>
  );
}
