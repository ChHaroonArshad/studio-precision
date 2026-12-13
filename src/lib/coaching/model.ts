import { z } from "zod";

export const coachingKind = z.enum(["coaching", "outcome", "workout_note", "measurement", "consent"]);
export const coachingCursor = z.iso.datetime({ offset: true });
export type CoachingKind = z.infer<typeof coachingKind>;
export const measurementFields = [
  ["weight", "Weight (kg)"], ["height", "Height (cm)"], ["waist", "Waist (cm)"],
  ["hip", "Hip (cm)"], ["chest", "Chest (cm)"], ["arm", "Arm (cm)"],
  ["thigh", "Thigh (cm)"], ["body_fat", "Body fat (%)"],
] as const;
export const bodyFatMethods = ["caliper", "bioimpedance", "scan", "other_measured"] as const;
export const coachingBoard = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unavailable") }),
  z.object({
    kind: z.literal("ready"), assigned: z.boolean(), measurement_allowed: z.boolean(),
    rows: z.array(z.object({
      record_id: z.uuid(), revision: z.number().int().positive(), kind: coachingKind,
      content: z.record(z.string(), z.string()), recorded_at: coachingCursor,
      mine: z.boolean(), shared: z.boolean(),
    })).max(21),
  }),
]);
export type CoachingRow = Extract<z.infer<typeof coachingBoard>, { kind: "ready" }>["rows"][number];
export type CoachingContext = {
  gymId: string;
  role: "member" | "trainer";
  memberId?: string;
  workoutId?: string;
};
