"use client";

import { useState } from "react";
import { mealLabels, nutritionMeals, type Food, type PlanItem } from "@/lib/nutrition/model";
import { Button } from "@/components/ui/button";
import { NutritionField, NutritionForm, nutritionInput, type NutritionAction } from "./form";

export function PlanBuilder({ action, foods, planId, version, name, days, items = [] }: {
  action: NutritionAction; foods: Food[]; planId?: string; version: number; name?: string; days?: number; items?: PlanItem[];
}) {
  const [meals, setMeals] = useState<{ id: number; item?: PlanItem }[]>(
    () => items.length ? items.map((item, index) => ({ id: index, item })) : [{ id: 0 }],
  );
  const [nextId, setNextId] = useState(meals.length);
  return <NutritionForm action={action} label="Save draft">
    <input type="hidden" name="id" value={planId ?? ""} /><input type="hidden" name="version" value={version} />
    <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
      <NutritionField label="Plan name"><input name="name" className={nutritionInput} defaultValue={name} maxLength={100} required /></NutritionField>
      <NutritionField label="Days in rotation"><input name="days" type="number" min="1" max="7" className={nutritionInput} defaultValue={days ?? 1} required /></NutritionField>
    </div>
    {meals.map(({ id, item }, index) => <fieldset className="min-w-0 space-y-3 rounded-xl border border-border bg-background/80 p-3" key={id}>
      <legend className="px-2 text-sm font-bold text-sage-deep">Meal item {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <NutritionField label="Day"><input name="day" type="number" min="1" max="7" className={nutritionInput} defaultValue={item?.day ?? 1} required /></NutritionField>
        <NutritionField label="Meal"><select name="meal" className={nutritionInput} defaultValue={item?.meal ?? "breakfast"}>
          {nutritionMeals.map(meal => <option value={meal} key={meal}>{mealLabels[meal]}</option>)}
        </select></NutritionField>
        <NutritionField label="Servings"><input name="portion" className={nutritionInput} inputMode="decimal" defaultValue={item?.portion ?? "1"} required /></NutritionField>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <NutritionField label="Food"><select name="food_id" defaultValue={item?.food.id ?? ""} className={nutritionInput} required>
          <option value="">Select a food</option>{foods.map(food => <option key={food.id} value={food.id}>{food.name} · {food.serving} {food.unit}</option>)}
        </select></NutritionField>
        <NutritionField label="Optional substitution"><select name="substitute_id" defaultValue={item?.substitute?.id ?? ""} className={nutritionInput}>
          <option value="">Choose if applicable</option>{foods.map(food => <option key={food.id} value={food.id}>{food.name}</option>)}
        </select></NutritionField>
      </div>
      <NutritionField label="Preparation notes"><textarea name="notes" className={nutritionInput} rows={2} maxLength={400} defaultValue={item?.notes} /></NutritionField>
      {meals.length > 1 ? <Button type="button" variant="ghost" onClick={() => setMeals(current => current.filter(meal => meal.id !== id))}>Remove item {index + 1}</Button> : null}
    </fieldset>)}
    {meals.length < 56 ? <Button type="button" variant="secondary" onClick={() => {
      setMeals(current => [...current, { id: nextId }]);
      setNextId(current => current + 1);
    }}>Add meal item</Button> : null}
  </NutritionForm>;
}
