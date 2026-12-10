import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { trainerPageSize } from "./routes";
import { trainerWorkloadSchema, workloadPageSize, type TrainerWorkloadSelection } from "./workload";

type Supabase = AuthenticatedUser["supabase"];
const timestamp = z.iso.datetime({ offset: true });
const staffStatus = z.enum(["active", "revoked"]);
const count = z.number().int().nonnegative();
const rosterRow = z.object({ trainer_id: z.uuid(), trainer_name: z.string().nullable(), trainer_status: staffStatus, member_count: count });
const assignmentRow = z.object({
  assignment_id: z.uuid(), trainer_id: z.uuid().nullable(), trainer_name: z.string().nullable(), trainer_status: staffStatus.nullable(),
  member_id: z.uuid(), full_name: z.string().min(1), member_number: z.string().min(1), member_status: z.enum(["active", "archived"]),
  assigned_at: timestamp, ended_at: timestamp.nullable(), total_count: count,
});

export type TrainerRosterRow = z.infer<typeof rosterRow>;
export type TrainerAssignmentRow = z.infer<typeof assignmentRow>;
type Failure = { kind: "pending" | "unavailable" };
type ListResult<Row> = { kind: "ready"; rows: Row[] } | Failure;

function readFailure(code?: string): Failure {
  return { kind: ["PGRST202", "42883", "42P01"].includes(code ?? "") ? "pending" : "unavailable" };
}

export async function readTrainerWorkload(client: Supabase, gymId: string, selection: TrainerWorkloadSelection) {
  try {
    const { data, error } = await client.rpc("trainer_workload_report", {
      p_gym: gymId, p_from: selection.from ?? null, p_to: selection.to ?? null, p_trainer: selection.trainer ?? null,
      p_offset: (selection.page - 1) * workloadPageSize,
    });
    if (error?.code === "22023") return { kind: "invalid" } as const;
    if (error?.code === "42501") return { kind: "denied" } as const;
    if (error) return readFailure(error.code);
    const parsed = trainerWorkloadSchema.safeParse(data);
    if (!parsed.success) return readFailure();
    if (selection.trainer && parsed.data.kind === "ready" &&
      (parsed.data.rows.length !== 1 || parsed.data.rows[0]?.trainer_id !== selection.trainer)) return readFailure();
    return parsed.data;
  } catch {
    return readFailure();
  }
}

export async function readTrainerRoster(supabase: Supabase, gymId: string, options: {
  trainerId?: string; activeOnly?: boolean; offset?: number; limit?: number;
} = {}): Promise<ListResult<TrainerRosterRow>> {
  try {
    const { data, error } = await supabase.rpc("trainer_roster", {
      p_gym_id: gymId, p_trainer_id: options.trainerId, p_active_only: options.activeOnly ?? false,
      p_offset: options.offset ?? 0, p_limit: options.limit ?? trainerPageSize + 1,
    }, { get: true });
    return error ? readFailure(error.code) : { kind: "ready", rows: z.array(rosterRow).parse(data) };
  } catch {
    return readFailure();
  }
}

export async function readAssignableTrainers(supabase: Supabase, gymId: string): Promise<ListResult<TrainerRosterRow>> {
  const trainers: TrainerRosterRow[] = [];
  const batchSize = 100;
  for (let offset = 0; ; offset += batchSize) {
    const result = await readTrainerRoster(supabase, gymId, { activeOnly: true, offset, limit: batchSize + 1 });
    if (result.kind !== "ready") return result;
    trainers.push(...result.rows.slice(0, batchSize));
    if (result.rows.length <= batchSize) return { kind: "ready", rows: trainers };
  }
}

export async function readTrainerAssignments(supabase: Supabase, gymId: string, options: {
  trainerId?: string; memberId?: string; history?: boolean; search?: string; page?: number; limit?: number;
} = {}): Promise<ListResult<TrainerAssignmentRow>> {
  try {
    const { data, error } = await supabase.rpc("trainer_assignment_members", {
      p_gym_id: gymId, p_trainer_id: options.trainerId, p_member_id: options.memberId,
      p_history: options.history ?? false, p_query: options.search ?? "", p_offset: ((options.page ?? 1) - 1) * trainerPageSize,
      p_limit: options.limit ?? trainerPageSize + 1,
    }, { get: true });
    return error ? readFailure(error.code) : { kind: "ready", rows: z.array(assignmentRow).parse(data) };
  } catch {
    return readFailure();
  }
}
