import { z } from "zod";

export const nutritionCategories = ["produce", "grains", "protein", "dairy", "prepared", "drinks", "other"] as const;
export const nutritionMeals = ["breakfast", "lunch", "dinner", "snack"] as const;
export const servingUnits = ["g", "ml", "piece", "cup", "serving"] as const;
export const mealLabels = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snacks", water: "Water" };
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/);
const version = z.number().int().positive();
const timestamp = z.iso.datetime({ offset: true });
const nutrientValues = z.object({ kcal: decimal, protein: decimal, carbs: decimal, fat: decimal, fiber: decimal.nullable() });
const food = z.object({ id: z.uuid(), name: z.string(), serving: decimal, unit: z.enum(servingUnits), source: z.string(), nutrients: nutrientValues });
const libraryFood = food.extend({ category: z.enum(nutritionCategories), archived: z.boolean() });
const mealItem = z.object({
  day: z.number().int(), meal: z.enum(nutritionMeals), portion: decimal, food,
  substitute: food.nullable(), notes: z.string(),
});
const planVersion = z.object({ version, name: z.string(), published_at: timestamp.nullable() });
const member = z.object({ id: z.uuid(), full_name: z.string(), member_number: z.string() });

export const librarySchema = z.object({ foods: z.array(libraryFood) });
export const plansSchema = librarySchema.extend({
  plans: z.array(planVersion.extend({ id: z.uuid() })), members: z.array(member), today: z.iso.date(),
  plan: z.object({
    id: z.uuid(), latest: version, versions: z.array(planVersion),
    selected: planVersion.extend({ days: z.number().int(), items: z.array(mealItem) }),
    assignments: z.array(z.object({ id: z.uuid(), version, starts_on: z.iso.date(), full_name: z.string() })),
  }).nullable(),
});
export const nutritionWeekSchema = z.object({
  from:z.iso.date(),through:z.iso.date(),days_logged:z.number().int().min(0).max(7),
  totals:nutrientValues.extend({water:decimal}),
});
export type NutritionWeek = z.infer<typeof nutritionWeekSchema>;

export const diarySchema = librarySchema.extend({
  member: z.uuid().nullable(), members: z.array(member), day: z.iso.date(), today: z.iso.date(),
  items: z.array(z.object({ id: z.uuid(), meal: z.enum([...nutritionMeals, "water"]), food: food.nullable(), portion: decimal, version })).default([]),
  totals: nutrientValues.extend({ water: decimal }).optional(),
  recent: z.array(food.pick({ id: true, name: true, serving: true, unit: true })).default([]),
  assignments: z.array(planVersion.pick({ name: true, version: true }).extend({ id: z.uuid(), starts_on: z.iso.date() })).default([]),
  meal_plan: planVersion.pick({ name: true, version: true }).extend({ starts_on: z.iso.date(), items: z.array(mealItem) }).nullable().optional(),
  guidance: z.array(z.object({ id: z.uuid(), note: z.string() })).default([]),
});

export type Food = z.infer<typeof libraryFood>;
export type PlanItem = z.infer<typeof mealItem>;
export type DiaryData = z.infer<typeof diarySchema>;
export type PlanData = z.infer<typeof plansSchema>;

const cents = BigInt(100);
const mills = BigInt(1000);
const millionths = mills * mills;

// Display rounding operates on decimal digits. PostgreSQL retains the exact total.
export function displayNutrition(value: string) {
  const [whole, fractional = ""] = value.split(".");
  const hundredths = BigInt(whole) * cents + BigInt((fractional + "00").slice(0, 2))
    + BigInt((fractional[2] ?? "0") >= "5" ? 1 : 0);
  const decimals = (hundredths % cents).toString().padStart(2, "0").replace(/0+$/, "");
  return (hundredths / cents).toLocaleString("en") + (decimals ? "." + decimals : "");
}

function milliscale(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * mills + BigInt((fraction + "000").slice(0, 3));
}

// Food and portion inputs have at most three decimal places each.
export function plannedNutrition(items: PlanItem[]): Food["nutrients"] {
  function total(nutrient: keyof Food["nutrients"]) {
    let amount = BigInt(0);
    for (const item of items) {
      const estimate = item.food.nutrients[nutrient];
      if (estimate === null) return null;
      amount += milliscale(item.portion) * milliscale(estimate);
    }
    return (amount / millionths).toString() + "." + (amount % millionths).toString().padStart(6, "0");
  }
  return { kcal: total("kcal") ?? "0", protein: total("protein") ?? "0", carbs: total("carbs") ?? "0",
    fat: total("fat") ?? "0", fiber: total("fiber") };
}
