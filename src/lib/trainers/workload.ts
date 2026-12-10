import { z } from "zod";

import { isCalendarDate } from "@/lib/memberships/dates";
import { classCapacityMetrics, parseReportRange, reportsHref } from "@/lib/reports/model";

export const workloadPageSize = 20;
const day = z.string().refine(isCalendarDate);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const minutes = z.number().nonnegative();
const row = z.object({
  trainer_id: z.uuid(), trainer_name: z.string().nullable(), trainer_status: z.enum(["active", "revoked"]),
  current_members: count, scheduled: count, completed: count, cancelled: count,
  scheduled_minutes: minutes, completed_minutes: minutes, capacity: count, bookings: count, held: count,
  workouts_issued: count, workouts_completed: count, assignments_started: count, assignments_ended: count,
  assignments_at_close: count,
});

export const trainerWorkloadSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ready"), timezone: z.string().min(1), from: day, to: day, today: day, rows: z.array(row).max(workloadPageSize + 1) }),
  z.object({ kind: z.literal("limited") }),
  z.object({ kind: z.literal("unconfigured") }),
  z.object({ kind: z.literal("trainer_unavailable") }),
]);
export type TrainerWorkloadRow = z.infer<typeof row>;
export type TrainerWorkloadReport = Extract<z.infer<typeof trainerWorkloadSchema>, { kind: "ready" }>;
export type TrainerWorkloadSelection = { from?: string; to?: string; trainer?: string; page: number };

export function parseTrainerWorkload(from: unknown, to: unknown, trainer: unknown, page: unknown): TrainerWorkloadSelection | null {
  const range = parseReportRange(from, to);
  if (!range || [range.from, range.to].some((value) => value && (value < "0002-01-01" || value > "9998-12-31"))) return null;
  const selected = trainer == null || trainer === "" ? undefined : z.uuid().safeParse(trainer);
  if (selected && !selected.success) return null;
  const number = page == null || page === "" ? 1 : typeof page === "string" && /^[1-9]\d{0,3}$/.test(page) ? Number(page) : 0;
  if (number < 1 || number > 1000 || (selected && number !== 1)) return null;
  return { ...range, trainer: selected?.data.toLowerCase(), page: number };
}

export function workloadHref(gymId: string, selection: Partial<TrainerWorkloadSelection> = {}, exportCsv = false) {
  const { from, to, trainer, page } = selection;
  return reportsHref(gymId, { view: "trainer-workload", from, to, trainer, page: page && page > 1 ? page : undefined }, exportCsv);
}

export function workloadMonthRange(first: string, today: string) {
  if (first > today) return null;
  const end = new Date(first + "T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const last = end.toISOString().slice(0, 10);
  return { from: first, to: last < today ? last : today };
}

export function workloadMetrics(workload: TrainerWorkloadRow) {
  const { utilization_percent } = classCapacityMetrics({ capacity: workload.capacity, occupied: workload.held });
  return [
    { label: "Current assigned members", value: workload.current_members },
    { label: "Scheduled sessions", value: workload.scheduled },
    { label: "Completed sessions", value: workload.completed },
    { label: "Cancelled sessions", value: workload.cancelled },
    { label: "Scheduled minutes", value: workload.scheduled_minutes },
    { label: "Completed session minutes", value: workload.completed_minutes },
    { label: "Bookings recorded", value: workload.bookings },
    { label: "Completed session capacity", value: workload.capacity },
    { label: "Bookings held for completed sessions", value: workload.held },
    { label: "Booking utilization (%)", value: utilization_percent },
    { label: "Prescriptions issued", value: workload.workouts_issued },
    { label: "Prescriptions completed", value: workload.workouts_completed },
    { label: "Assignments started", value: workload.assignments_started },
    { label: "Assignments ended", value: workload.assignments_ended },
    { label: "Assignments at period close", value: workload.assignments_at_close },
  ];
}
