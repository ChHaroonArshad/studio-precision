import {
  Activity, Bell, Building2, CalendarDays, ChartNoAxesColumnIncreasing, CircleHelp, ClipboardList,
  Clock3, Dumbbell, Gauge, HeartPulse, LayoutDashboard, ScanLine, Shield, Ticket, UsersRound, Zap,
  type LucideIcon,
} from "lucide-react";

export type DashboardRole = "trainer" | "member" | "super-admin";

type Metric = { label: string; period: string; icon: LucideIcon };
type Panel = {
  id: string;
  title: string;
  icon: LucideIcon;
  empty?: string;
  wide?: boolean;
  navLabel?: string;
  actions?: string[];
};

type DashboardDefinition = {
  title: string;
  navTitle: string;
  scopeLabel: string;
  summaryTitle: string;
  intro: string;
  featureLabel: string;
  featurePending: string;
  scopeIcon: LucideIcon;
  metrics: Metric[];
  panels: Panel[];
};

export const dashboardDefinitions: Record<DashboardRole, DashboardDefinition> = {
  trainer: {
    title: "Trainer",
    navTitle: "Trainer workspace",
    scopeLabel: "Coaching workspace",
    summaryTitle: "Coaching at a glance",
    intro: "Plan your coaching day, follow member assignments, and review what’s coming up.",
    featureLabel: "Next on your schedule",
    featurePending: "Schedule setup pending",
    scopeIcon: ClipboardList,
    metrics: [
      { label: "Assigned members", period: "Current roster", icon: UsersRound },
      { label: "Sessions", period: "This week", icon: CalendarDays },
      { label: "Workouts assigned", period: "This week", icon: Dumbbell },
    ],
    panels: [
      { id: "schedule", title: "Upcoming training sessions", navLabel: "Schedule", icon: CalendarDays, wide: true, empty: "Your training sessions will appear when scheduling is connected." },
      { id: "workload", title: "Workload summary", navLabel: "Workload", icon: Gauge, empty: "Coaching hours will appear when your schedule is connected." },
      { id: "assigned-members", title: "Assigned members", navLabel: "Assigned members", icon: UsersRound, wide: true, empty: "Your roster will appear when member assignments are connected." },
      { id: "workout-assignments", title: "Workout assignments", navLabel: "Workouts", icon: Dumbbell, empty: "Workout assignments will appear when programming is connected." },
      { id: "member-activity", title: "Recent member activity", navLabel: "Member activity", icon: Activity, wide: true, empty: "Activity from your assigned members will appear here." },
      { id: "quick-actions", title: "Quick actions", navLabel: "Quick actions", icon: Zap, actions: ["Plan a workout", "Schedule a session", "Log a coaching note"] },
    ],
  },
  member: {
    title: "Member",
    navTitle: "Member workspace",
    scopeLabel: "Member workspace",
    summaryTitle: "Training at a glance",
    intro: "See your studio schedule, training plan, and progress in one place.",
    featureLabel: "Up next",
    featurePending: "Session details pending",
    scopeIcon: HeartPulse,
    metrics: [
      { label: "Studio visits", period: "This month", icon: ScanLine },
      { label: "Workouts completed", period: "This month", icon: Dumbbell },
      { label: "Training streak", period: "Consecutive weeks", icon: Activity },
    ],
    panels: [
      { id: "membership", title: "Membership overview", navLabel: "Membership", icon: Ticket, wide: true, empty: "Your plan and membership dates will appear when memberships are connected." },
      { id: "attendance", title: "Attendance summary", navLabel: "Attendance", icon: ScanLine, empty: "Your studio visits will appear when check-ins are connected." },
      { id: "workouts", title: "Assigned workouts", navLabel: "Workouts", icon: Dumbbell, wide: true, empty: "Your assigned training plan will appear when workouts are connected." },
      { id: "progress", title: "Fitness progress", navLabel: "Progress", icon: ChartNoAxesColumnIncreasing, empty: "Your progress will appear when training logs are connected." },
      { id: "sessions", title: "Upcoming sessions", navLabel: "Sessions", icon: CalendarDays, wide: true, empty: "Your booked sessions will appear when scheduling is connected." },
      { id: "notifications", title: "Recent notifications", navLabel: "Notifications", icon: Bell, empty: "Studio announcements will appear when notifications are connected." },
    ],
  },
  "super-admin": {
    title: "Super Admin",
    navTitle: "Platform administration",
    scopeLabel: "Platform preview",
    summaryTitle: "Platform at a glance",
    intro: "Review studio tenant status, platform activity, and the support queue.",
    featureLabel: "Support queue",
    featurePending: "Support overview pending",
    scopeIcon: Shield,
    metrics: [
      { label: "Gym tenants", period: "All tenants", icon: Building2 },
      { label: "Active gyms", period: "Tenant status", icon: Activity },
      { label: "Suspended gyms", period: "Tenant status", icon: Shield },
    ],
    panels: [
      { id: "gym-tenants", title: "Gym tenants", navLabel: "Gym tenants", icon: Building2, wide: true, empty: "Tenant records will appear when platform access is connected." },
      { id: "tenant-status", title: "Tenant status summary", icon: Gauge, empty: "Tenant status totals will appear when platform access is connected." },
      { id: "platform-activity", title: "Platform activity", navLabel: "Platform activity", icon: Clock3, wide: true, empty: "Platform events will appear when audit data is connected." },
      { id: "support", title: "Support overview", navLabel: "Support", icon: CircleHelp, empty: "Support cases will appear when support is connected." },
      { id: "platform-actions", title: "Quick actions", navLabel: "Quick actions", icon: Zap, wide: true, actions: ["Review tenant onboarding", "Open support queue", "View platform audit trail"] },
    ],
  },
};

export const dashboardOverview = { id: "overview", title: "Overview", icon: LayoutDashboard };

export function memberWorkspacePanels() {
  return dashboardDefinitions.member.panels.filter(({id})=>id!=="progress"&&id!=="notifications");
}
