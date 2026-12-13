import { z } from "zod";

import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { isCalendarDate } from "@/lib/memberships/dates";

const date = z.string().refine(isCalendarDate);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const membershipAttrition = z.array(z.object({
  month: date, through: date, opening: count, retained: count, suspended: count, cancelled: count, expired: count, archived: count,
  attrition_percent: z.number().min(0).max(100).nullable(),
})).max(12);

export const attendanceTotalsSchema = z.object({
  visits: count, completed: count, open: count, known_durations: count, unknown_durations: count,
  known_minutes: z.number().nonnegative().nullable(), average_minutes: z.number().nonnegative().nullable(),
});
export type AttendanceTotals = z.infer<typeof attendanceTotalsSchema>;

export function attendanceTotalRows(totals: AttendanceTotals) {
  return [
    ["Total visits", totals.visits],
    ["Completed visits", totals.completed],
    ["Open visits", totals.open],
    ["Known durations", totals.known_durations],
    ["Unknown durations", totals.unknown_durations],
    ["Total known minutes", totals.known_minutes],
    ["Average known minutes", totals.average_minutes],
  ] as const;
}
const unsignedMinor = z.string().regex(/^\d{1,30}$/);
const signedMinor = z.string().regex(/^-?\d{1,30}$/);
const money = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/), digits: z.number().int().min(0).max(3),
  gross: unsignedMinor, reversed: unsignedMinor, net: signedMinor, cash: unsignedMinor, bank: unsignedMinor,
  billed: unsignedMinor, outstanding: unsignedMinor, terms: count, partial: count, settled: count, reversal_count: count,
});

export const reportSchema = z.discriminatedUnion("kind", [
  z.object({kind: z.literal("unconfigured")}),
  z.object({
    kind: z.literal("ready"), timezone: z.string().min(1), from: date, to: date, today: date,
    grain: z.union([z.literal(1), z.literal(7)]),
    membership: z.object({active: count, expired: count, upcoming: count, renewals: count,
      suspended:count.optional(),cancelled:count.optional(),cancellations:count.optional()}),
    plans: z.array(z.object({plan_name: z.string(), members: count})),
    attendance: count,
    workouts: z.object({scheduled: count, completed: count}),
    trainers: z.object({active: count, coaches: count, started: count, ended: count}),
    classes: z.object({sessions: count, class_cancelled: count, completed: count, capacity: count, bookings: count,
      member_cancelled: count, class_cancelled_seats: count, occupied: count}),
    money: z.array(money),
    trend: z.array(z.object({day: date, through: date, attendance: count, completions: count,registrations:count.optional()})).min(1).max(53),
    plan:z.uuid().nullable().optional(),
    plan_options:z.array(z.object({id:z.uuid(),name:z.string()})).max(200).optional(),
    registrations:count.nullable().optional(),
    sold:count.optional(),
    methods:z.array(z.object({
      method:z.enum(["cash","bank_transfer","online","external_card"]),currency:money.shape.currency,digits:money.shape.digits,
      gross:unsignedMinor,reversed:unsignedMinor,net:signedMinor,
    })).optional(),
    monthly:z.array(z.object({month:date,currency:money.shape.currency,digits:money.shape.digits,net:signedMinor})).optional(),
    attrition: membershipAttrition.optional(),
  }),
]);

export type GymReport = Extract<z.infer<typeof reportSchema>, {kind: "ready"}>;
export function recordedCardAmounts(report:GymReport,entry:GymReport["money"][number]) {
  const matching=report.methods?.filter(row=>row.currency===entry.currency && row.digits===entry.digits);
  const external=matching?.find(row=>row.method==="external_card")?.gross??"0";
  const online=matching?.find(row=>row.method==="online")?.gross
    ?? String(BigInt(entry.gross)-BigInt(entry.cash)-BigInt(entry.bank)-BigInt(external));
  return {external,online};
}
export type ReportRange = {from?: string; to?: string};
export type ReportSelection = ReportRange & {plan?: string};
export type ReportQuery = Record<string,string|string[]|undefined>;
export const attendanceFrequencyPageSize=20;

export function classCapacityMetrics({ capacity, occupied }: Pick<GymReport["classes"], "capacity" | "occupied">) {
  return {
    available_seats: Math.max(0, capacity - occupied),
    utilization_percent: capacity ? Math.round(occupied * 1000 / capacity) / 10 : null,
  };
}

export function attendancePeriods(today: string) {
  const week = new Date(today + "T00:00:00Z");
  week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7);
  return [
    { label: "Today", from: today, to: today },
    { label: "Week to date", from: week.toISOString().slice(0, 10), to: today },
    { label: "Month to date", from: today.slice(0, 7) + "-01", to: today },
  ];
}
export function attendanceFrequencyPage(value:unknown) {
  return typeof value==="string"&&/^[1-9]\d{0,4}$/.test(value)?Math.min(10000,Number(value)):1;
}

export function parseReportRange(from: unknown,to: unknown): ReportRange | null {
  const start = from === "" || from == null ? undefined : from;
  const end = to === "" || to == null ? undefined : to;
  if ((start !== undefined && (typeof start !== "string" || !isCalendarDate(start)))
    || (end !== undefined && (typeof end !== "string" || !isCalendarDate(end)))) return null;
  if (start && end) {
    const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
    if (days < 0 || days > 365) return null;
  }
  return {from: start, to: end};
}

export function parseReportSelection(from:unknown,to:unknown,plan:unknown):ReportSelection|null {
  const range=parseReportRange(from,to);
  if (!range) return null;
  if (plan==null || plan==="") return range;
  const valid=z.uuid().safeParse(plan);
  return valid.success?{...range,plan:valid.data.toLowerCase()}:null;
}

export function reportsHref(gymId: string,query: Record<string,string|number|undefined> = {},exportCsv = false) {
  const params = new URLSearchParams();
  for (const [key,value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key,String(value));
  const base = `/gyms/${gymId}/admin/reports` + (exportCsv ? "/export" : "");
  return params.size ? base + "?" + params : base;
}

export function formatReportMoney(raw: string,currency: string,digits: number) {
  return raw.startsWith("-") ? "−" + formatPlanPrice(raw.slice(1),currency,digits) : formatPlanPrice(raw,currency,digits);
}
