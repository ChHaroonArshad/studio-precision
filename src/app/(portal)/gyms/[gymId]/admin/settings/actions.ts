"use server";

import { refresh, revalidatePath } from "next/cache";

import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { dayField, gymSettingsEditTokenSchema, gymSettingsHref, gymSettingsSchema, weekdays, type GymSettingsState } from "@/lib/gyms/settings";
import { planCurrencyForeignKey } from "@/lib/membership-plans/catalogue";

const fields = new Set(["displayName", "timezone", "currency", "editToken", ...weekdays.flatMap((_, day) => [
  dayField(day, "mode"), dayField(day, "opens"), dayField(day, "closes"),
])]);

export async function saveGymSettings(
  gymId: string,
  _previous: GymSettingsState,
  formData: FormData,
): Promise<GymSettingsState> {
  function fail(message: string, details?: Omit<Extract<GymSettingsState, { status: "error" }>, "status" | "message">): GymSettingsState {
    refresh();
    return { status: "error", message, ...details };
  }

  if (typeof gymId !== "string") return fail("Gym Admin access is required to change these settings.");
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind === "forbidden") return fail("Gym Admin access is required to change these settings.");
  if (access.kind === "unavailable") return fail("We couldn’t verify access to this gym. Try again.");

  if (!(formData instanceof FormData)) return fail("Reopen Gym Settings and try again.");
  const entries = new Map<string, string>();
  for (const [field, value] of formData) {
    // React includes $ACTION_ fields in native form submissions.
    if (field.startsWith("$ACTION_")) continue;
    if (!fields.has(field) || entries.has(field) || typeof value !== "string" || value.length > 1000) {
      return fail("This submission contains unsupported settings. Reopen Gym Settings and try again.");
    }
    entries.set(field, value);
  }

  const editToken = gymSettingsEditTokenSchema.safeParse(entries.get("editToken"));
  if (!editToken.success) return fail("Reopen Gym Settings and try again.");

  const values = {
    displayName: entries.get("displayName") ?? "",
    timezone: entries.get("timezone") ?? "",
    currency: entries.get("currency") ?? "",
    days: weekdays.map((_, day) => ({
      mode: entries.get(dayField(day, "mode")) ?? "",
      opens: entries.get(dayField(day, "opens")) ?? "",
      closes: entries.get(dayField(day, "closes")) ?? "",
    })),
  };
  const parsed = gymSettingsSchema.safeParse(values);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const { path, message } of parsed.error.issues) {
      const name = path[0] === "days" ? `hours-${String(path[1])}-${String(path[2])}` : String(path[0]);
      errors[name] ??= path[2] === "mode" ? "Choose whether the gym is open or closed." : message;
    }
    return fail("Review the highlighted fields and try again.", { errors, values, editToken: editToken.data });
  }

  const { membership, supabase } = access;
  const { displayName, timezone, currency, days } = parsed.data;
  const draft = { values, editToken: editToken.data };
  try {
    const { data, error } = await supabase.rpc("save_gym_settings", {
      p_gym_id: membership.gymId,
      p_name: displayName,
      p_timezone: timezone,
      p_currency: currency,
      p_opening_hours: days.map(({ mode, opens, closes }) => mode === "closed" ? null : [opens, closes]),
      p_expected_updated_at: editToken.data || null,
    });
    if (error?.code === "42501") return fail("Settings could not be saved. Your gym access or write permissions may have changed.", draft);
    if (error?.code === "23503" && error.message.includes(planCurrencyForeignKey)) {
      return fail("Settings were not saved. Keep the current currency and try again.", {
        ...draft,
        errors: { currency: "Currency is locked once the gym has a membership plan, including an inactive plan." },
      });
    }
    if (error?.code === "23514") {
      return fail("The database could not accept these settings. Check the timezone, currency, and opening hours.", draft);
    }
    if (data === false && !error) {
      refresh();
      return { status: "stale" };
    }
    if (data !== true || error) return fail("We couldn’t confirm the save. Check the current settings before trying again.", draft);
  } catch {
    return fail("We couldn’t confirm the save. Check the current settings before trying again.", draft);
  }

  revalidatePath(gymSettingsHref(membership.gymId));
  revalidatePath(gymPortalHref(membership.gymId, "gym_admin"));
  revalidatePath("/account");
  return { status: "success" };
}
