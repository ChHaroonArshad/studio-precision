"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { memberProfileHref } from "@/lib/members/directory-filters";
import { trainerDetailsHref, trainerMemberHref, trainerRosterHref } from "@/lib/trainers/routes";

export type TrainerAssignmentState = { status: "idle" } | { status: "success" | "error"; message: string };

export async function changePrimaryTrainer(gymId: string, memberId: string, expectedId: string | null, previousTrainerId: string | null,
  _previous: TrainerAssignmentState, form: FormData): Promise<TrainerAssignmentState> {
  const denied = { status: "error", message: "Active Gym Admin access is required to manage trainer assignments." } as const;
  if (typeof gymId !== "string") return denied;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return denied;
  const selection = z.uuid().or(z.literal(""));
  const valid = z.object({ memberId: z.uuid(), expectedId: z.uuid().nullable(), previousTrainerId: z.uuid().nullable(), trainerId: selection });
  if (!(form instanceof FormData) || form.getAll("trainerId").length !== 1
    || [...form.keys()].some(field => field !== "trainerId" && !field.startsWith("$ACTION_"))) {
    return { status: "error", message: "This submission is invalid. Reopen the member profile and try again." };
  }
  const values = valid.safeParse({ memberId, expectedId, previousTrainerId, trainerId: form.get("trainerId") });
  if (!values.success) return { status: "error", message: "Choose an active trainer or select the option to end the assignment." };

  const gym = access.membership.gymId;
  const trainer = values.data.trainerId || null;
  const unconfirmed = { status: "error", message: "The change could not be confirmed. Reload the member profile before retrying." } as const;
  try {
    const { data, error } = await access.supabase.rpc("change_trainer_assignment", {
      p_gym_id: gym, p_member_id: values.data.memberId, p_trainer_id: trainer, p_expected_assignment_id: values.data.expectedId,
    });
    if (error?.code === "42501") return denied;
    if (["PGRST202", "42883"].includes(error?.code ?? "")) {
      return { status: "error", message: "Trainer assignments are awaiting database activation for this environment." };
    }
    if (data === "conflict" || ["23505", "40001"].includes(error?.code ?? "")) {
      revalidatePath(memberProfileHref(gym, memberId));
      return { status: "error", message: "The assignment changed. Review the current trainer before saving again." };
    }
    if (error) return unconfirmed;
    if (data === "not_eligible") return { status: "error", message: "Choose an active member and an active trainer in this gym." };
    if (data === "unchanged") return { status: "success", message: "The trainer assignment is already up to date." };
    if (data !== "assigned" && data !== "ended") return unconfirmed;

    revalidatePath(memberProfileHref(gym, memberId));
    revalidatePath(trainerRosterHref(gym));
    revalidatePath(gymPortalHref(gym, "trainer"));
    revalidatePath(trainerMemberHref(gym, memberId));
    for (const id of new Set([trainer, previousTrainerId])) {
      if (id) revalidatePath(trainerDetailsHref(gym, id));
    }
    return { status: "success", message: data === "assigned" ? "Primary trainer saved." : "Assignment ended. Its history is preserved." };
  } catch {
    return unconfirmed;
  }
}
