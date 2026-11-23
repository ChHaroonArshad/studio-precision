import {
  CalendarDays,
  ChartNoAxesCombined,
  CircleGauge,
  ClipboardCheck,
  CreditCard,
  Dumbbell,
  Megaphone,
  Settings2,
  UserRoundCog,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

export type Portal = "platform" | "gym" | "trainer" | "member";

export type NavigationItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
};

export type NavigationGroup = {
  label: string;
  items: NavigationItem[];
};

export const gymAdminNavigation: NavigationGroup[] = [
  {
    label: "Workspace",
    items: [
      { label: "Overview", href: "/", icon: CircleGauge, active: true },
      { label: "Members", href: "/members", icon: UsersRound, disabled: true },
      {
        label: "Memberships",
        href: "/memberships",
        icon: CreditCard,
        disabled: true,
      },
      {
        label: "Attendance",
        href: "/attendance",
        icon: ClipboardCheck,
        disabled: true,
      },
    ],
  },
  {
    label: "Studio",
    items: [
      { label: "Trainers", href: "/trainers", icon: UserRoundCog, disabled: true },
      { label: "Workouts", href: "/workouts", icon: Dumbbell, disabled: true },
      { label: "Schedule", href: "/schedules", icon: CalendarDays, disabled: true },
      { label: "Payments", href: "/payments", icon: CreditCard, disabled: true },
      {
        label: "Reports",
        href: "/reports",
        icon: ChartNoAxesCombined,
        disabled: true,
      },
    ],
  },
  {
    label: "Account",
    items: [
      {
        label: "Announcements",
        href: "/announcements",
        icon: Megaphone,
        disabled: true,
      },
      { label: "Settings", href: "/settings", icon: Settings2, disabled: true },
    ],
  },
];
