"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { gymPortalHref, gymRoles, type GymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { nutritionCategories, nutritionMeals, servingUnits } from "@/lib/nutrition/model";

export type NutritionState = { status: "idle" } | { status: "success" | "error"; message: string };
const kindSchema = z.enum(["food", "archive", "plan", "publish", "assign", "log", "correct", "guidance"]);
export type NutritionActionKind = z.infer<typeof kindSchema>;
const quantity = z.string().regex(/^\d{1,5}(?:\.\d{1,3})?$/);
const revision = z.coerce.number().int().min(0).max(10000);
const id = z.uuid();
const date = z.iso.date();
const shortText = z.string().trim().min(1).max(100);
const schemas = {
  food: z.object({ name: shortText, category: z.enum(nutritionCategories), serving: quantity, unit: z.enum(servingUnits),
    kcal: quantity, protein: quantity, carbs: quantity, fat: quantity, fiber: z.union([quantity, z.literal("")]), source: z.string().trim().min(1).max(300) }),
  archive: z.object({ id, archived: z.enum(["true", "false"]).transform(value => value === "true") }),
  plan: z.object({
    id: z.union([id, z.literal("")]).transform(value => value || undefined), version: revision, name: shortText,
    days: z.coerce.number().int().min(1).max(7),
    items: z.array(z.object({ day: z.coerce.number().int().min(1).max(7), meal: z.enum(nutritionMeals), food_id: id,
      portion: quantity, substitute_id: z.union([id, z.literal("")]), notes: z.string().max(400) })).min(1).max(56),
  }),
  publish: z.object({ id, version: revision }),
  assign: z.object({ id, version: revision, member_id: id, day: date }),
  log: z.object({ id: z.union([id, z.literal("")]).transform(value => value || undefined), meal: z.enum([...nutritionMeals, "water"]), day: date, portion: quantity }),
  correct: z.object({ id, version: revision, portion: quantity, voided: z.enum(["true", "false"]).transform(value => value === "true") }),
  guidance: z.object({ member_id: id, day: date, note: z.string().trim().min(1).max(800) }),
};
const errors: Record<string, string> = {
  "23505": "This item or start date is already in use.",
  "23514": "Review the portion or entry limits and try again.",
  "40001": "Someone changed this record. Refresh before saving your edit.",
  "42501": "You no longer have access to this operation.",
  "22023": "Review the portion, dates, and selected foods.",
};

export async function saveNutrition(gym: string, role: GymRole, request: string, kind: NutritionActionKind,
  _state: NutritionState, form: FormData): Promise<NutritionState> {
  if (!id.safeParse(gym).success || !id.safeParse(request).success || !gymRoles.includes(role)
    || !kindSchema.safeParse(kind).success) return { status: "error", message: "Refresh the page and try again." };
  const access = await requireGymRole(gym, role);
  if (access.kind !== "authorized") return { status: "error", message: "The nutrition workspace is unavailable." };
  const values: Record<string, unknown> = Object.fromEntries(form);
  if (kind === "plan") {
    const fields = ["day", "meal", "food_id", "portion", "substitute_id", "notes"];
    const entries = fields.map(field => [field, form.getAll(field)] as const);
    values.items = form.getAll("food_id").map((_, index) => Object.fromEntries(entries.map(([field, list]) => [field, list[index]])));
  }
  const input = schemas[kind].safeParse(values);
  if (!input.success) return { status: "error", message: "Check the required fields and use at most three decimal places for portions and nutrient estimates." };

  const { data, error } = await access.supabase.rpc("nutrition_write", {
    p_gym: access.membership.gymId, p_role: role, p_request: request, p_kind: kind, p: input.data,
  });
  if (error || data !== true) return { status: "error", message: errors[error?.code ?? ""] ?? "Your change could not be saved. Refresh and try again." };
  revalidatePath(gymPortalHref(access.membership.gymId, role) + "/nutrition");
  return { status: "success", message: "Saved." };
}
