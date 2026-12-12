"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gymPortalHref, gymRoles, type GymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { communicationCategories, communicationChannels } from "@/lib/communications/model";

export type CommunicationState = { status: "idle" } | { status: "success" | "error"; message: string };

const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("mark"), id: z.uuid().nullable() }),
  z.object({ kind: z.literal("consent"), channel: z.enum(communicationChannels), category: z.enum(communicationCategories), enabled: z.boolean() }),
  z.object({ kind: z.literal("rules") }),
  z.object({ kind: z.literal("resend"), id: z.uuid() }),
]);
type Command = z.infer<typeof command>;
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const errorMessage = (message: string) => ({ status: "error", message } as const);

function intervals(value: FormDataEntryValue | null, min: number, max: number, limit = 6) {
  if (typeof value !== "string" || value.length > 42) return null;
  if (!value.trim()) return [];
  const tokens = value.split(",").map(token => token.trim());
  if (tokens.length > limit || tokens.some(token => !/^\d{1,4}$/.test(token) || Number(token) < min || Number(token) > max)) return null;
  return tokens.map(Number);
}

export async function communicationAction(gym: string, role: GymRole, intent: Command, _state: CommunicationState, form: FormData): Promise<CommunicationState> {
  const parsed = command.safeParse(intent);
  if (!parsed.success || !z.uuid().safeParse(gym).success || !gymRoles.includes(role)) return errorMessage("Refresh the page and try again.");
  const access = await requireGymRole(gym, role);
  if (access.kind !== "authorized") return errorMessage("Workspace access is unavailable.");
  const operation = parsed.data;
  const supabase = access.supabase;
  const p_gym = access.membership.gymId;
  const path = gymPortalHref(p_gym, role) + "/notifications";
  try {
    if (operation.kind === "mark") {
      const { data, error } = await supabase.rpc("communication_mark", { p_gym, p_role: role, p_event: operation.id });
      if (error) return errorMessage("Read status could not be saved. Please try again.");
      revalidatePath(path);
      if (data !== true) return errorMessage("No notifications were updated. The inbox has been refreshed.");
      return { status: "success", message: "Read status saved." };
    }
    if (operation.kind === "consent") {
      const { data, error } = await supabase.rpc("communication_preference", {
        p_gym, p_channel: operation.channel, p_category: operation.category, p_enabled: operation.enabled,
      });
      if (error) return errorMessage("The preference could not be saved. Please try again.");
      if (data !== true) return errorMessage("Verify your contact for this channel before enabling it.");
      revalidatePath(path);
      return { status: "success", message: "Preference saved." };
    }
    if (role !== "gym_admin") return errorMessage("A Gym Admin is required for this action.");
    if (operation.kind === "resend") {
      const { data, error } = await supabase.rpc("communication_resend", { p_gym, p_delivery: operation.id });
      if (error || data !== true) return errorMessage("This delivery is no longer eligible for resend.");
      revalidatePath(path);
      return { status: "success", message: "Resend queued for the original recipient." };
    }
    const days = intervals(form.get("membership_days"), 0, 30, 7);
    const minutes = intervals(form.get("class_minutes"), 15, 2880);
    const start = clock.safeParse(form.get("quiet_start"));
    const end = clock.safeParse(form.get("quiet_end"));
    if (!days || days.filter(day=>day!==0).length>6 || !minutes || !start.success || !end.success) {
      return errorMessage("Enter up to six advance intervals per reminder type, an optional 0 for expiry day, and both quiet-hour times.");
    }
    const { data, error } = await supabase.rpc("communication_save_rules", {
      p_gym, p_days: days, p_minutes: minutes, p_billing: form.get("billing_reminders") === "on", p_start: start.data, p_end: end.data,
    });
    if (error || data !== true) return errorMessage("Reminder rules could not be saved.");
    revalidatePath(path);
    return { status: "success", message: "Reminder rules saved." };
  } catch {
    return errorMessage("Communications are temporarily unavailable.");
  }
}
