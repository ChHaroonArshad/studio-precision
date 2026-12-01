"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { attendanceHref } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
import { isCalendarDate } from "@/lib/memberships/dates";

export type CheckInState =
  | { status: "idle" }
  | { status: "success" | "duplicate" | "error"; message: string };

export async function recordCheckIn(gymId: string, expectedDate: string, _previous: CheckInState, form: FormData): Promise<CheckInState> {
  if (typeof gymId !== "string") return { status: "error", message: "Active Gym Admin access is required to record attendance." };
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return { status: "error", message: "Active Gym Admin access is required to record attendance." };
  if (!(form instanceof FormData) || form.getAll("memberId").length !== 1 || typeof expectedDate !== "string" || !isCalendarDate(expectedDate)
    || [...form.keys()].some((field) => field !== "memberId" && !field.startsWith("$ACTION_"))) {
    return { status: "error", message: "This submission is invalid. Reopen Attendance and choose a member." };
  }
  const memberId = z.uuid().safeParse(form.get("memberId"));
  if (!memberId.success) return { status: "error", message: "Choose an active member before checking in." };

  const gym = access.membership.gymId;
  const unconfirmed = { status: "error", message: "The check-in could not be confirmed. Review the attendance log before trying again." } as const;
  try {
    const { data, error } = await access.supabase.rpc("record_attendance", {
      p_gym_id: gym, p_member_id: memberId.data, p_expected_date: expectedDate,
    });
    if (["PGRST202", "42883"].includes(error?.code ?? "")) {
      return { status: "error", message: "Check-ins are awaiting database activation for this environment." };
    }
    if (error?.code === "42501") return { status: "error", message: "Your gym access changed. Reopen Attendance to continue." };
    if (error) return unconfirmed;
    if (data === "not_eligible") return { status: "error", message: "Check-ins require an active member in this gym and a configured timezone." };
    if (data === "date_changed") {
      revalidatePath(attendanceHref(gym));
      return { status: "error", message: "The gym’s local date changed. Review today’s date before submitting again." };
    }
    if (data !== "recorded" && data !== "already_checked_in") return unconfirmed;
    revalidatePath(attendanceHref(gym));
    return data === "recorded"
      ? { status: "success", message: "Check-in recorded." }
      : { status: "duplicate", message: "This member is already checked in today." };
  } catch {
    return unconfirmed;
  }
}
