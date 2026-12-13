"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireGymRole } from "@/lib/auth/gym-access";
import { gymPortalHref } from "@/config/portals";
import { bodyFatMethods, coachingKind, measurementFields, type CoachingContext, type CoachingKind } from "@/lib/coaching/model";

type State = { status: "idle" | "error" | "success"; request: string; message?: string };
const contextSchema = z.object({ gymId: z.uuid(), role: z.enum(["member","trainer"]), memberId: z.uuid().optional(), workoutId: z.uuid().optional() });
const decimal = z.string().regex(/^\d{1,4}(?:\.\d{1,2})?$/);
const note = z.string().trim().min(1).max(1500);

export async function saveCoaching(context: CoachingContext, kind: CoachingKind, record: string | null, revision: number,
  _state: State, form: FormData): Promise<State> {
  const parsed = contextSchema.safeParse(context);
  const request = z.uuid().safeParse(form.get("coachingRequest"));
  const fail = (message: string): State => ({ status: "error", message, request: request.data ?? randomUUID() });
  if (!parsed.success || !request.success || !coachingKind.safeParse(kind).success ||
    (record && !z.uuid().safeParse(record).success) || !Number.isSafeInteger(revision) || revision < 0)
    return fail("Refresh this page before saving.");
  const { gymId, role, memberId, workoutId } = parsed.data;
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return fail("This training workspace is unavailable.");

  let content: Record<string, string | boolean>;
  if (kind === "consent") {
    const choice = z.enum(["yes","no"]).safeParse(form.get("allowed"));
    if (!choice.success) return fail("Choose whether the current trainer can record measurements.");
    content = { allowed: choice.data === "yes" };
  } else if (kind === "measurement") {
    content = {};
    for (const [field] of measurementFields) {
      const raw = form.get(field);
      if (raw === null || raw === "") continue;
      const value = decimal.safeParse(raw);
      if (!value.success) return fail("Use a positive measurement with up to two decimal places.");
      content[field] = value.data;
    }
    if (!Object.keys(content).length) return fail("Enter at least one measurement.");
    if (content.body_fat) {
      const method = z.enum(bodyFatMethods).safeParse(form.get("method"));
      if (!method.success) return fail("Choose the method used to measure body fat.");
      content.method = method.data;
    }
  } else {
    const value = note.safeParse(form.get("text"));
    if (!value.success) return fail("Enter a note of 1 to 1,500 characters.");
    content = { text: value.data, share: kind === "workout_note" && form.get("share") === "yes" };
  }
  const { data, error } = await access.supabase.rpc("coaching_save", {
    p_gym: access.membership.gymId, p_role: role, p_member: memberId ?? null, p_workout: workoutId ?? null,
    p_kind: kind, p_request: request.data, p_record: record, p_revision: revision, p_content: content,
  });
  if (data === "conflict" || error?.code === "40001") return fail("This record changed. Reload before saving again.");
  if (error?.code === "42501") return fail("This action is no longer available for your assignment or sharing permissions.");
  if (error?.code === "22023") return fail("Check the values and try again.");
  if (error || data !== "saved") return fail("The change could not be saved. Try again.");
  const portal = gymPortalHref(access.membership.gymId, role);
  revalidatePath(portal + "/progress");
  if (workoutId) revalidatePath(portal + "/workouts/" + workoutId);
  if (role === "trainer" && memberId) revalidatePath(portal + "/members/" + memberId);
  // Keep a retried form idempotent and give the next intentional save a new request.
  return { status: "success", message: kind === "consent" ? "Measurement permissions updated." : "Training record saved.", request: randomUUID() };
}
