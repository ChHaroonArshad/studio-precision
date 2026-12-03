import { z } from "zod";

export const metrics = {
  weight: ["Body weight", "kg"], height: ["Height", "cm"], waist: ["Waist", "cm"], hip: ["Hip", "cm"],
  chest: ["Chest", "cm"], arm: ["Arm", "cm"], thigh: ["Thigh", "cm"], body_fat: ["Measured body fat estimate", "%"],
} as const;
export type Metric = keyof typeof metrics;
export const sources = { caliper: "Caliper measurement", bioimpedance: "Bioimpedance device", scan: "Scan", other_measured: "Other measurement" } as const;
export const categories = { attendance: "Attendance consistency", workouts: "Workout completion", strength: "Strength", training: "Training performance", measurements: "Personal measurements", wellness: "Wellness habit" } as const;
export const units = ["visits", "sessions", "kg", "cm", "km", "minutes", "days", "times"] as const;
export const statuses = ["active", "paused", "complete"] as const;
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/);
const dates = z.iso.date();
const measurement = z.object({
  weight: decimal.optional(), height: decimal.optional(), waist: decimal.optional(), hip: decimal.optional(),
  chest: decimal.optional(), arm: decimal.optional(), thigh: decimal.optional(), body_fat: decimal.optional(),
  method: z.enum(Object.keys(sources) as [keyof typeof sources, ...(keyof typeof sources)[]]).optional(), notes: z.string().optional(),
});
const goal = z.object({
  title: z.string(), category: z.enum(Object.keys(categories) as [keyof typeof categories, ...(keyof typeof categories)[]]),
  unit: z.enum(units), status: z.enum(statuses), target: decimal, current: decimal, due: dates.nullable(),
});
const revision = z.object({ version: z.number().int().positive(), recorded_on: dates });
export const progressBoard = z.object({
  member: z.uuid().nullable(), today: dates,
  roster: z.array(z.object({ id: z.uuid(), full_name: z.string(), member_number: z.string() })),
  sharing: z.object({ id: z.uuid().nullable(), training: z.boolean(), measurements: z.boolean(), version: z.number().int().nonnegative() }).optional(),
  records: z.array(z.discriminatedUnion("kind", [
    revision.extend({ id: z.uuid(), kind: z.literal("measurement"), value: measurement, history: z.tuple([]) }),
    revision.extend({ id: z.uuid(), kind: z.literal("goal"), value: goal,
      history: z.array(revision.extend({ status: z.enum(statuses), current: decimal, target: decimal, unit: z.enum(units) })) }),
  ])).default([]),
  training: z.array(z.object({ day: dates, attendance: z.number().int().nonnegative(), workouts: z.number().int().nonnegative() })).nullable().optional(),
  strength: z.array(z.object({ day: dates, exercise: z.string(), kg: decimal })).default([]),
  nutrition_days: z.number().int().nonnegative().nullable().optional(),
});
export type ProgressBoard = z.infer<typeof progressBoard>;
export type Measurement = Extract<ProgressBoard["records"][number], { kind: "measurement" }>;
export type Goal = Extract<ProgressBoard["records"][number], { kind: "goal" }>;
export type ProgressRole = "member" | "trainer";

export const metricKeys = Object.keys(metrics) as Metric[];
const amount = z.string().trim().regex(/^\d{1,5}(?:\.\d{1,3})?$/);
const optionally = z.union([amount, z.literal("")]);
const newOrExisting = z.object({ version: z.coerce.number().int().min(0).max(10000),
  id: z.union([z.uuid(), z.literal("")]).transform(value => value || undefined),
});
export const progressInputs = {
  measurement: newOrExisting.extend({
    day: dates, weight: optionally, height: optionally, waist: optionally, hip: optionally, chest: optionally,
    arm: optionally, thigh: optionally, body_fat: optionally, notes: z.string().trim().max(800),
    weight_unit: z.enum(["kg", "lb"]), length_unit: z.enum(["cm", "in"]), method: z.union([measurement.shape.method.unwrap(), z.literal("")]),
  }).refine(input => metricKeys.some(key => input[key] !== "") && Boolean(input.body_fat) === Boolean(input.method)),
  goal: newOrExisting.extend({
    title: z.string().trim().min(1).max(100), category: goal.shape.category, unit: goal.shape.unit, status: goal.shape.status,
    target: amount, current: optionally, due: z.union([dates, z.literal("")]),
  }),
  hide: z.object({ id: z.uuid(), version: z.coerce.number().int().positive().max(10000) }),
  share: z.object({ id: z.uuid(), version: z.coerce.number().int().min(0).max(10000),
    training: z.boolean(), measurements: z.boolean() }),
};

export function progressPage(value: unknown) {
  return typeof value === "string" && /^\d{1,3}$/.test(value) ? Math.max(1, Math.min(201, Number(value))) : 1;
}

export function progressAmount(value: string | undefined) {
  return value?.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}
