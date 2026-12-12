"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { attendanceHref, parseAttendanceFilters } from "@/lib/attendance/filters";
import { requireGymRole } from "@/lib/auth/gym-access";
import { isCalendarDate } from "@/lib/memberships/dates";
import { couldBeContactSearch } from "@/lib/members/search-privacy";

export async function applyAttendanceFilters(gymId: string, panel: "check-in" | "attendance-log", data: FormData) {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") redirect("/account");
  const query = Object.fromEntries(["q","lookup","date","view","member"].flatMap(key => {
    const value = data.get(key);
    return typeof value === "string" ? [[key,value]] : [];
  }));
  const filters = parseAttendanceFilters(query);
  const href = attendanceHref(access.membership.gymId, filters);
  redirect(href + (panel === "check-in" && query.lookup && couldBeContactSearch(query.lookup.trim())
    ? "#private-member-search" : "#" + panel));
}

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
    if (data === "membership_ineligible") return { status: "error", message: "This member has no eligible membership term today." };
    if (data === "previous_visit_open") return { status: "error", message: "Check out the previous visit before recording a new one." };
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

const timestamp = z.iso.datetime({ offset: true });
const visitReference = z.object({
  member: z.uuid(), day: z.iso.date(), start: timestamp, end: timestamp.nullable().optional(),
}).strict();

const invalidVisit = { status: "error", message: "Review the selected visit and the submitted values." } as const;
const changedVisit = { status: "error", message: "This visit has changed. Review the current values before continuing." } as const;
const noAccess = { status: "error", message: "Active Gym Admin access is required to manage visits." } as const;
const unconfirmedVisit = { status: "error", message: "The change could not be confirmed. Review the attendance log before retrying." } as const;

export async function checkOutVisit(gymId: string, _previous: CheckInState, form: FormData): Promise<CheckInState> {
  if (typeof gymId !== "string") return noAccess;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return noAccess;
  if (!(form instanceof FormData) || form.getAll("visit").length !== 1
    || [...form.keys()].some(key => key !== "visit" && !key.startsWith("$ACTION_"))) return invalidVisit;
  const raw = form.get("visit");
  if (typeof raw !== "string" || raw.length > 250) return invalidVisit;
  const gym = access.membership.gymId;
  try {
    const reference = visitReference.safeParse(JSON.parse(raw));
    if (!reference.success || reference.data.end != null) return invalidVisit;
    const { member, day, start } = reference.data;
    const { data, error } = await access.supabase.rpc("close_attendance_visit", {
      p_gym: gym, p_member: member, p_day: day, p_expected_start: start,
    });
    if (error?.code === "42501") return noAccess;
    if (error || (data !== "closed" && data !== "stale")) return unconfirmedVisit;
    revalidatePath(attendanceHref(gym));
    return data === "closed" ? { status: "success", message: "Checkout recorded." } : changedVisit;
  } catch {
    return unconfirmedVisit;
  }
}

export async function correctVisit(gymId: string, target: unknown, _previous: CheckInState, form: FormData): Promise<CheckInState> {
  if (typeof gymId !== "string") return noAccess;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return noAccess;
  const reference = visitReference.safeParse(target);
  const fields = ["checkIn", "checkOut", "reason"];
  if (!reference.success || !(form instanceof FormData) || fields.some(key => form.getAll(key).length !== 1)
    || [...form.keys()].some(key => !fields.includes(key) && !key.startsWith("$ACTION_"))) return invalidVisit;
  const input = z.object({
    checkIn: timestamp, checkOut: z.union([timestamp, z.literal("")]), reason: z.string().trim().min(1).max(500),
  }).safeParse(Object.fromEntries(form));
  if (!input.success) return { status: "error", message: "Enter offset-aware timestamps and a reason of 1 to 500 characters." };
  const { checkIn, checkOut, reason } = input.data;
  const { member, day, start, end } = reference.data;
  const gym = access.membership.gymId;
  try {
    const { data, error } = await access.supabase.rpc("correct_attendance_visit", {
      p_gym: gym, p_member: member, p_day: day, p_expected_start: start, p_expected_end: end ?? null,
      p_start: checkIn, p_end: checkOut || null, p_reason: reason,
    });
    if (error?.code === "42501") return noAccess;
    if (error) return unconfirmedVisit;
    if (data === "invalid") return { status: "error", message: "Check-in must stay on the original gym-local date. Checkout must follow check-in and cannot reopen a completed visit." };
    if (data === "overlap") return { status: "error", message: "These times overlap another recorded visit." };
    if (data === "unchanged") return { status: "success", message: "The submitted times already match this visit." };
    if (data !== "corrected" && data !== "stale") return unconfirmedVisit;
    revalidatePath(attendanceHref(gym));
    return data === "corrected" ? { status: "success", message: "Correction saved with its reason and original timestamps." } : changedVisit;
  } catch {
    return unconfirmedVisit;
  }
}
