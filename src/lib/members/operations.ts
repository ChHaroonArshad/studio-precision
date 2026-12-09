import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

const stamp = z.iso.datetime({ offset: true });
const workoutSummary = z.object({
  id: z.uuid(), title: z.string(), assigned_at: stamp, scheduled_on: z.iso.date(), timezone: z.string(),
  ended_at: stamp.nullable(), completed_at: stamp.nullable(), exercises: z.number().int().min(1).max(20),
  template_trainer: z.string().nullable(),
});
export const activityLabels = {
  member_created: "Member record created", member_updated: "Member record last updated",
  membership_assigned: "Membership assigned", membership_renewed: "Membership renewed",
  member_checked_in: "Member checked in", payment_recorded: "Payment recorded", payment_reversed: "Payment reversed",
  trainer_assigned: "Trainer assigned", trainer_removed: "Trainer assignment ended",
  workout_assigned: "Workout assigned", workout_completed: "Workout completed",
} as const;
const activityEntry = z.object({
  kind: z.enum(Object.keys(activityLabels) as [keyof typeof activityLabels, ...(keyof typeof activityLabels)[]]),
  key: z.string(), occurred_at: stamp, record_id: z.uuid().nullable(), label: z.string().nullable(),
});

async function read<T>(
  supabase: AuthenticatedUser["supabase"], gymId: string, memberId: string,
  view: "workouts" | "activity", page: number, schema: z.ZodType<T>,
) {
  try {
    const { data, error } = await supabase.rpc("admin_member_operations", {
      p_gym: gymId, p_member: memberId, p_view: view, p_page: page,
    }, { get: true });
    if (error || data === null) return { kind: "unavailable" } as const;
    const result = z.array(schema).max(13).safeParse(data);
    return result.success
      ? { kind: "ready", rows: result.data.slice(0, 12), more: result.data.length > 12 } as const
      : { kind: "unavailable" } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export function readMemberWorkouts(supabase: AuthenticatedUser["supabase"], gymId: string, memberId: string, page: number) {
  return read(supabase, gymId, memberId, "workouts", page, workoutSummary);
}

export function readMemberActivity(supabase: AuthenticatedUser["supabase"], gymId: string, memberId: string, page: number) {
  return read(supabase, gymId, memberId, "activity", page, activityEntry);
}
