import { formatMembershipDate } from "@/lib/memberships/dates";
import type { AttendanceVisit } from "@/lib/attendance/read";

export function AttendanceDate({ date }: { date: string }) {
  return <time className="type-number" dateTime={date}>{formatMembershipDate(date)}</time>;
}

export function CheckInTime({ timestamp, timezone, showDate = false }: { timestamp: string; timezone: string; showDate?: boolean }) {
  let time: string;
  const options: Intl.DateTimeFormatOptions = {
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
    ...(showDate ? { month: "short", day: "numeric", year: "numeric" } : {}),
  };
  try {
    time = new Intl.DateTimeFormat("en", { ...options, timeZone: timezone })
      .format(new Date(timestamp));
  } catch {
    // Keep an explicit UTC timestamp visible if the runtime lacks a stored IANA zone.
    time = new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" })
      .format(new Date(timestamp));
  }
  return <time className="type-number" dateTime={timestamp}>{time}</time>;
}

export function VisitOutcome({ visit }: { visit: AttendanceVisit }) {
  if (!visit.session_tracked) return <span>Duration unknown</span>;
  if (!visit.checked_out_at) return <span className="font-bold text-sage-deep">Open visit</span>;
  const minutes = Math.floor((Date.parse(visit.checked_out_at) - Date.parse(visit.checked_in_at)) / 60_000);
  const hours = Math.floor(minutes / 60);
  const duration = minutes === 0 ? "Under 1 min" : [hours ? hours + " hr" : "", minutes % 60 ? minutes % 60 + " min" : ""].filter(Boolean).join(" ");
  return <span>Out <CheckInTime timestamp={visit.checked_out_at} timezone={visit.timezone} showDate /> · <strong className="type-number text-foreground">{duration}</strong></span>;
}
