import { randomUUID } from "node:crypto";

const foods = [
  ["Whole wheat roti", "grains", "1", "piece", "110", "3.5", "19", "2", "2"],
  ["Chana", "protein", "150", "g", "220", "11", "34", "4", "9"],
  ["Masoor daal", "protein", "180", "g", "195", "12", "28", "4", "7"],
  ["Plain yogurt", "dairy", "125", "g", "75", "4", "6", "4", ""],
  ["Banana", "produce", "1", "piece", "105", "1", "27", "0.3", "3"],
  ["Rolled oats", "grains", "40", "g", "150", "5", "27", "3", "4"],
];

export async function seedNutritionFoods(write, gym, actor) {
  for (const [name, category, serving, unit, kcal, protein, carbs, fat, fiber] of foods) {
    const created = await write({ id: actor }, "nutrition_write", {
      p_gym: gym, p_role: "gym_admin", p_request: randomUUID(), p_kind: "food",
      p: { name, category, serving, unit, kcal, protein, carbs, fat, fiber, source: "Synthetic estimate for local QA" },
    });
    if (!created) throw new Error("Could not seed the disposable nutrition catalogue.");
  }
}
