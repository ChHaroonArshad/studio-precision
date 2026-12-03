import { z } from "zod";

export const retentionViews = ["people", "classes", "trainers", "leads"] as const;
export const retentionSignals = ["renewal", "attendance", "workouts", "classes"] as const;
export const retentionFilters = ["attention", "all", ...retentionSignals] as const;
export type RetentionView = typeof retentionViews[number];
export type RetentionFilter = typeof retentionFilters[number];
const id = z.uuid();
const text = z.string();
const count = z.int().nonnegative();
const day = z.iso.date();
export const peopleEvidence = z.object({ id, full_name: text, member_number: text,
  recent_visits: count, previous_visits: count, scheduled_workouts: count, completed_workouts: count, unfinished_workouts: count,
  recent_bookings: count, previous_bookings: count, ends_before: day.nullable(), has_renewal: z.boolean(), signals: z.array(z.enum(retentionSignals)) });
export const classEvidence = z.object({ id, title: text, sessions: count, seats: count, bookings: count, full_sessions: count });
export const trainerEvidence = z.object({ id, name: text, assigned: count, upcoming: count });
export const leadEvidence = z.object({ starts_on: day, ends_before: day, leads: count, converted: count });

export const retentionPageSize = 12;
export const retentionHref = (gym: string) => `/gyms/${gym}/admin/retention`;
