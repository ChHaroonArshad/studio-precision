"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { progressInputs } from "@/lib/progress/model";

type State = { status: "idle" } | { status: "success" | "error"; message: string };
const kindSchema = z.enum(["measurement", "goal", "hide", "share"]);
export type ProgressAction = z.infer<typeof kindSchema>;

export async function saveProgress(gym: string, request: string, kind: ProgressAction, _state: State, form: FormData): Promise<State> {
  if (!z.uuid().safeParse(gym).success || !z.uuid().safeParse(request).success || !kindSchema.safeParse(kind).success)
    return { status: "error", message: "Refresh the page and try again." };
  const access = await requireGymRole(gym, "member");
  if (access.kind !== "authorized") return { status: "error", message: "Your member workspace is unavailable." };
  const fields: Record<string, unknown> = Object.fromEntries(form);
  if (kind === "share") {
    fields.training = form.get("training") === "yes";
    fields.measurements = form.get("measurements") === "yes";
  }
  const parsed = progressInputs[kind].safeParse(fields);
  if (!parsed.success) return { status: "error", message: kind === "measurement"
    ? "Enter at least one measurement. Include the method if you enter a body fat estimate."
    : "Check the required fields and try again." };
  const { error, data } = await access.supabase.rpc("member_progress_write", {
    p_gym: access.membership.gymId, p_request: request, p_kind: kind, p: parsed.data,
  });
  if (error || data !== true) {
    const message = error?.code === "40001" ? "This record changed. Refresh before saving again."
      : error?.code === "22023" ? "Check that dates, units, and values are valid."
        : "Your change could not be saved.";
    return { status: "error", message };
  }
  revalidatePath(gymPortalHref(access.membership.gymId, "member") + "/progress");
  return { status: "success", message: kind === "share" ? "Sharing updated." : "Progress saved." };
}
