"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { gymPortalHref, type GymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { mediaEnabled } from "@/lib/exercise-media/storage";

export type ArchiveState = { status: "idle" } | { status: "error" | "success"; message: string };

export async function changeArchive(gym: string, role: GymRole, exercise: string, asset: string, archived: boolean): Promise<ArchiveState> {
  if (!mediaEnabled() || (role !== "gym_admin" && role !== "trainer")
    || !z.uuid().safeParse(exercise).success || !z.uuid().safeParse(asset).success)
    return { status: "error", message: "Media editing is unavailable." };
  const access = await requireGymRole(gym, role);
  if (access.kind !== "authorized") return { status: "error", message: "Media editing is unavailable." };
  const { error, data } = await access.supabase.rpc("exercise_media_set_archive", {
    p_gym: access.membership.gymId, p_role: role, p_asset: asset, p_archive: archived,
  });
  if (error || data !== true) return { status: "error", message: error?.code === "23505"
    ? "An active replacement already uses this slot. Archive it before restoring this version."
    : "This media status could not be changed." };
  revalidatePath(gymPortalHref(access.membership.gymId, role) + "/workouts/library/" + exercise);
  return { status: "success", message: archived ? "Media archived for new workouts." : "Media restored." };
}
