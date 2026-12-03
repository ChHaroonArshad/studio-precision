import assert from "node:assert/strict";
import { test } from "node:test";
import { diarySchema, displayNutrition, plannedNutrition } from "../src/lib/nutrition/model.ts";

test("estimated plan totals multiply exact decimal portions and propagate unknown fiber", () => {
  const food = { nutrients: { kcal: "110.123", protein: "3.4", carbs: "18.2", fat: "2.77", fiber: null } };
  const amounts = plannedNutrition([{ portion: "0.333", food }, { portion: "0.002", food }]);
  assert.deepEqual(amounts, { kcal: "36.891205", protein: "1.139000", carbs: "6.097000", fat: "0.927950", fiber: null });
  assert.equal(displayNutrition(amounts.kcal), "36.89");
  assert.equal(displayNutrition("999999999999999.995"), "1,000,000,000,000,000");
  assert.equal(displayNutrition("0.005"), "0.01");
});

test("an unlinked member gets an empty diary without fabricated totals", () => {
  const result = diarySchema.parse({ member: null, members: [], foods: [], day: "2026-12-03", today: "2026-12-03" });
  assert.deepEqual(result.items, []);
  assert.equal(result.totals, undefined);
  assert.equal(diarySchema.safeParse({ ...result, day: "2026-02-29" }).success, false);
});
