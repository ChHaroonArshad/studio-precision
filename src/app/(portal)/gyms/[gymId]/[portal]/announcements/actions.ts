"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { announcementFields, type AnnouncementState } from "@/lib/communications/announcements";

const outcome: Record<string, string> = {
  saved: "Draft saved.", published: "Publication confirmed.", archived: "Announcement archived.",
  stale: "This announcement changed. Refresh the page before trying again.",
  invalid_dates: "Choose future dates in the gym timezone, with expiry after publication and within one year.",
  invalid_audience: "Check that the plan or selected members belong to this gym and can receive announcements.",
  no_recipients: "No eligible recipients accept in-app service announcements.",
  audience_limit: "This audience exceeds 5,000 members. Select a smaller audience.",
  timezone_required: "Configure the gym timezone before saving.",
};

export async function changeAnnouncement(
  gymId: string, id: string, kind: "create" | "edit" | "publish" | "archive", revision: number | null,
  _previous: AnnouncementState, form: FormData,
): Promise<AnnouncementState> {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return { status: "error", message: "Gym Admin access is required." };
  if (!z.uuid().safeParse(id).success || !["create", "edit", "publish", "archive"].includes(kind)) {
    return { status: "error", message: "Invalid announcement request." };
  }
  let payload = {};
  if (kind === "create" || kind === "edit") {
    const numbers = form.get("numbers");
    const audience = form.get("audience");
    const parsed = announcementFields.safeParse({
      title: form.get("title"), message: form.get("message"), audience,
      plan: audience === "plan" ? form.get("plan") : "",
      numbers: audience === "selected" && typeof numbers === "string"
        ? numbers.split(/\r?\n/).map(value => value.trim()).filter(Boolean) : [],
      starts: form.get("starts"), expires: form.get("expires"),
    });
    if (!parsed.success) return { status: "error", message: "Check the highlighted fields.", errors: parsed.error.flatten().fieldErrors };
    payload = parsed.data;
  } else if (form.get("confirm") !== "yes") {
    return { status: "error", message: "Confirm the action before continuing." };
  }
  try {
    const { data, error } = await access.supabase.rpc("announcement_write", {
      p_gym: access.membership.gymId, p_id: id, p_action: kind, p_revision: revision, p_data: payload,
    });
    if (error || typeof data !== "string") return { status: "error", message: "The announcement could not be saved. Try again shortly." };
    const success = ["saved","published","archived"].includes(data);
    if (success) {
      revalidatePath(gymPortalHref(gymId, "gym_admin") + "/announcements");
      revalidatePath(gymPortalHref(gymId, "member") + "/announcements");
    }
    return { status: success ? "success" : "error", message: outcome[data] ?? "The announcement could not be saved." };
  } catch {
    return { status: "error", message: "The announcement could not be saved. Try again shortly." };
  }
}
