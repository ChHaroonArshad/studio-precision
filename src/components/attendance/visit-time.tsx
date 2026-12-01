import { formatMembershipDate } from "@/lib/memberships/dates";

export function AttendanceDate({ date }: { date: string }) {
  return <time className="type-number" dateTime={date}>{formatMembershipDate(date)}</time>;
}

export function CheckInTime({ timestamp, timezone }: { timestamp: string; timezone: string }) {
  let time: string;
  try {
    time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: timezone, timeZoneName: "short" })
      .format(new Date(timestamp));
  } catch {
    // Keep an explicit UTC timestamp visible if the runtime lacks a stored IANA zone.
    time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" })
      .format(new Date(timestamp));
  }
  return <time className="type-number" dateTime={timestamp}>{time}</time>;
}
