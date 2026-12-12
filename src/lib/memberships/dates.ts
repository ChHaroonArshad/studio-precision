const datePattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const dateFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function isCalendarDate(value: string) {
  if (!datePattern.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Use calendar fields and clamp to the target month, matching PostgreSQL date + interval.
export function membershipEndDate(start: string, months: number) {
  if (!isCalendarDate(start) || !Number.isInteger(months) || months < 1 || months > 60) return null;
  const [year, month, day] = start.split("-").map(Number);
  const monthEnd = new Date(0);
  monthEnd.setUTCFullYear(year, month - 1 + months + 1, 0);
  if (monthEnd.getUTCFullYear() > 9999) return null;
  monthEnd.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
  return monthEnd.toISOString().slice(0, 10);
}

export function calendarDateInZone(timezone: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now).map(({ type, value }) => [type, value]),
  );
  return parts.year + "-" + parts.month + "-" + parts.day;
}

export function formatMembershipDate(value: string) {
  return dateFormatter.format(new Date(value + "T00:00:00.000Z"));
}

export type TermAccessState = "available" | "suspended" | "cancelled";

export function termStatus(today: string, startsOn: string, endsBefore: string, access: TermAccessState = "available") {
  if (access === "cancelled") return "Cancelled";
  if (today >= endsBefore) return "Expired";
  if (today < startsOn) return "Upcoming";
  return access === "suspended" ? "Suspended" : "Active";
}

export function termLifecycleActions(status: ReturnType<typeof termStatus>) {
  if (status === "Active") return ["suspend","cancel"] as const;
  if (status === "Suspended") return ["resume","cancel"] as const;
  if (status === "Upcoming") return ["cancel"] as const;
  return [] as const;
}

export function membershipDaysRemaining(today: string, endsBefore: string) {
  // Use UTC midnights as calendar-day ordinals after resolving the local date.
  const difference = Date.parse(endsBefore + "T00:00:00Z") - Date.parse(today + "T00:00:00Z");
  return Math.max(0, difference / 86_400_000);
}
