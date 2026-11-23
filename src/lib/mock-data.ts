export const revenueData = [
  { month: "Jun", value: 42 },
  { month: "Jul", value: 57 },
  { month: "Aug", value: 49 },
  { month: "Sep", value: 68 },
  { month: "Oct", value: 73 },
  { month: "Nov", value: 86 },
] as const;

export const expiringMemberships = [
  { initials: "ZH", name: "Zara Hussain", plan: "Signature Annual", expires: "Nov 24", days: 1 },
  { initials: "AK", name: "Ahmed Khan", plan: "Performance Plus", expires: "Nov 25", days: 2 },
  { initials: "SM", name: "Sara Mahmood", plan: "Studio Monthly", expires: "Nov 27", days: 4 },
  { initials: "HA", name: "Hassan Ali", plan: "Signature Annual", expires: "Nov 29", days: 6 },
] as const;

export const recentActivity = [
  {
    initials: "FA",
    name: "Fatima Ahmed",
    action: "renewed Signature Annual",
    time: "8 min ago",
    tone: "sage" as const,
  },
  {
    initials: "OR",
    name: "Omar Raza",
    action: "completed a check-in",
    time: "14 min ago",
    tone: "neutral" as const,
  },
  {
    initials: "NL",
    name: "Noor Latif",
    action: "made a membership payment",
    time: "31 min ago",
    tone: "gold" as const,
  },
  {
    initials: "MS",
    name: "Mariam Shah",
    action: "joined Studio Monthly",
    time: "46 min ago",
    tone: "sage" as const,
  },
] as const;

export const todaysSessions = [
  {
    time: "09:30",
    period: "AM",
    title: "Form & Function",
    trainer: "Ibrahim Cole",
    attendance: "10 / 12",
  },
  {
    time: "12:00",
    period: "PM",
    title: "Reformer Foundations",
    trainer: "Lina Farooq",
    attendance: "8 / 10",
  },
  {
    time: "05:30",
    period: "PM",
    title: "Strength Atelier",
    trainer: "Daniyal Noor",
    attendance: "11 / 14",
  },
] as const;
