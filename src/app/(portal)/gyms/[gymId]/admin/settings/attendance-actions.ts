"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { attendanceHref } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymSettingsHref } from "@/lib/gyms/settings";

export type AttendanceSettingsState = { status: "idle" | "success" | "error"; message?: string };

const fields = z.strictObject({
  tracking: z.enum(["enabled", "disabled"]),
  grace: z.string().regex(/^[0-7]$/).transform(Number),
  revision: z.iso.datetime({ offset: true }),
});

export async function saveAttendanceSettings(gymId: string, _previous: AttendanceSettingsState, form: FormData): Promise<AttendanceSettingsState> {
  const unavailable = { status: "error", message: "Attendance settings could not be saved. Review the current values before retrying." } as const;
  if (typeof gymId !== "string" || !(form instanceof FormData)) return unavailable;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return { status: "error", message: "Active Gym Admin access is required." };

  const entries = [...form.entries()].filter(([key]) => !key.startsWith("$ACTION_"));
  const input = fields.safeParse(Object.fromEntries(entries));
  if (!input.success || entries.length !== 3) return { status: "error", message: "Choose tracking on or off and a grace period between zero and seven days." };
  const { tracking, grace, revision } = input.data;
  const gym = access.membership.gymId;
  try {
    const { data, error } = await access.supabase.rpc("save_attendance_settings", {
      p_gym: gym, p_enabled: tracking === "enabled", p_grace: grace, p_expected: revision,
    });
    if (error) return unavailable;
    if (data === "stale") {
      revalidatePath(gymSettingsHref(gym));
      return { status: "error", message: "A newer settings revision is available. Review the current values and submit again." };
    }
    if (data !== "saved" && data !== "unchanged") return unavailable;
    revalidatePath(gymSettingsHref(gym));
    revalidatePath(attendanceHref(gym));
    return { status: "success", message: data === "saved" ? "Attendance settings saved." : "Those attendance settings are already in place." };
  } catch {
    return unavailable;
  }
}
