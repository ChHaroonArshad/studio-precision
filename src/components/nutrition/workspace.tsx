import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { Apple, BookOpen, CalendarDays, CookingPot, Droplet } from "lucide-react";
import Link from "next/link";

import { saveNutrition, type NutritionActionKind } from "@/app/(portal)/gyms/[gymId]/[portal]/nutrition/actions";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Button } from "@/components/ui/button";
import type { GymRole } from "@/config/portals";
import {
  displayNutrition, mealLabels, nutritionCategories, nutritionMeals, plannedNutrition, servingUnits,
  type DiaryData, type Food, type NutritionWeek, type PlanData, type PlanItem,
} from "@/lib/nutrition/model";
import { NutritionField, NutritionForm, nutritionInput } from "./form";
import { PlanBuilder } from "./plan-builder";

type View = "foods" | "plans" | "diary";
type Data = { foods: Food[] } | PlanData | DiaryData;
type Props = {
  gym: string; role: GymRole; view: View; href: string; page: number; search: string; archived: boolean; data: Data;
  week?: NutritionWeek | null;
};
type Query = Record<string, string | number | null | undefined>;
const panel = "min-w-0 space-y-5 rounded-2xl border border-border bg-surface-raised p-4 shadow-sm sm:p-6";
const row = "min-w-0 rounded-xl border border-border bg-background/60 p-4";
const sub = "break-words text-sm leading-relaxed text-muted-foreground";

function url(href: string, params: Query) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, String(value));
  return query.size ? href + "?" + query.toString() : href;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border-strong p-4 text-sm text-muted-foreground">{children}</p>;
}

function Pager({ href, params, page, hasNext }: { href: string; params: Query; page: number; hasNext: boolean }) {
  if (page === 1 && !hasNext) return null;
  return <nav aria-label="Results pages" className="flex flex-wrap items-center gap-2">
    {page > 1 && <Button variant="secondary" asChild><Link prefetch={false} href={url(href, { ...params, page: page - 1 })}>Previous</Link></Button>}
    <span className="px-2 text-sm">Page {page}</span>
    {hasNext && page < 201 && <Button variant="secondary" asChild><Link prefetch={false} href={url(href, { ...params, page: page + 1 })}>Next</Link></Button>}
  </nav>;
}

function PickerSearch({ href, view, search, archived, params = {} }: {
  href: string; view: View; search: string; archived?: boolean; params?: Query;
}) {
  return <form action={href} className="flex flex-wrap items-end gap-3">
    <input type="hidden" name="view" value={view} />
    {Object.entries(params).map(([name, value]) => value ? <input type="hidden" key={name} name={name} value={value} /> : null)}
    <div className="min-w-36 flex-1">
      <NutritionField label="Search foods"><input type="search" name="q" defaultValue={search}
        className={nutritionInput} maxLength={100} placeholder="Name or category" /></NutritionField>
    </div>
    {archived !== undefined && <NutritionField label="Food status"><select name="archived" className={nutritionInput} defaultValue={archived ? "1" : ""}>
      <option value="">Active</option><option value="1">Archived</option>
    </select></NutritionField>}
    <Button type="submit" variant="secondary" className="min-h-11">Search</Button>
  </form>;
}

function Quantity({ name, value, required = true }: { name: string; value?: string; required?: boolean }) {
  return <input name={name} inputMode="decimal" maxLength={9} className={nutritionInput} defaultValue={value}
    pattern="[0-9]{1,5}([.][0-9]{1,3})?" required={required} />;
}

const nutrientLabels = { kcal: "Energy (kcal)", protein: "Protein (g)", carbs: "Carbs (g)", fat: "Fat (g)", fiber: "Fiber (g)" };
function Nutrients({ values }: { values: Food["nutrients"] }) {
  return <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
    {Object.entries(nutrientLabels).map(([key, label]) => {
      const value = values[key as keyof typeof values];
      return <div className="rounded-lg bg-surface-muted px-2.5 py-2" key={key}>
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="font-bold tabular-nums">{value === null ? "Unavailable" : displayNutrition(value)}</dd>
      </div>;
    })}
  </dl>;
}

function FoodLibrary(props: Props) {
  const { data, gym, role, href, archived, search, page } = props;
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
    <section className={panel}>
      <PanelHeading title="Food library" icon={<Apple />} detail="Estimates are for the indicated serving and depend on their source." />
      <PickerSearch href={href} view="foods" search={search} archived={role === "member" ? undefined : archived} />
      {!data.foods.length && <Empty>No matching foods. Try a different name, category, or status.</Empty>}
      <ul className="space-y-3">{data.foods.slice(0, 12).map(food => <li className={row} key={food.id}>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div><h3 className="break-words font-bold">{food.name}</h3>
            <p className={sub}>{food.category} · {displayNutrition(food.serving)} {food.unit} per serving</p></div>
          <span className="rounded-full bg-sage-soft px-2.5 py-1 text-xs font-bold text-sage-deep">{food.archived ? "Archived" : "Active"}</span>
        </div>
        <Nutrients values={food.nutrients} /><p className={sub + " mt-2"}>Source: {food.source}</p>
        {role === "gym_admin" && <div className="mt-3"><NutritionForm action={saveNutrition.bind(null, gym, role, randomUUID(), "archive")}
            label={food.archived ? "Reactivate " + food.name : "Archive " + food.name} secondary>
          <input type="hidden" name="id" value={food.id} /><input type="hidden" name="archived" value={String(!food.archived)} />
        </NutritionForm></div>}
      </li>)}</ul>
      <Pager href={href} page={page} hasNext={data.foods.length > 12} params={{ view: "foods", q: search, archived: archived ? "1" : null }} />
    </section>
    {role !== "member" && <section className={panel + " self-start"}>
      <PanelHeading title="Add a food" icon={<CookingPot />} detail="Enter estimates for one serving and record where they came from." />
      <NutritionForm action={saveNutrition.bind(null, gym, role, randomUUID(), "food")} label="Save food">
        <NutritionField label="Food name"><input name="name" maxLength={100} className={nutritionInput} required /></NutritionField>
        <NutritionField label="Category"><select className={nutritionInput} name="category">
          {nutritionCategories.map(category => <option key={category} value={category}>{category}</option>)}
        </select></NutritionField>
        <div className="grid grid-cols-2 gap-3">
          <NutritionField label="Serving quantity"><Quantity name="serving" /></NutritionField>
          <NutritionField label="Serving unit"><select className={nutritionInput} name="unit">
            {servingUnits.map(unit => <option value={unit} key={unit}>{unit}</option>)}
          </select></NutritionField>
          {Object.entries(nutrientLabels).map(([key, label]) => <NutritionField key={key} label={label + (key === "fiber" ? " (optional)" : "")}>
            <Quantity name={key} required={key !== "fiber"} />
          </NutritionField>)}
        </div>
        <NutritionField label="Nutrition source"><input name="source" maxLength={300} className={nutritionInput}
          placeholder="e.g. Package label, reviewed November 2026" required /></NutritionField>
      </NutritionForm>
    </section>}
  </div>;
}

function MealItems({ items }: { items: PlanItem[] }) {
  return !items.length ? <Empty>No meals planned for this day.</Empty> : <div className="space-y-3">
    <p className={sub}>Estimated totals for planned foods</p><Nutrients values={plannedNutrition(items)} />
    <ul className="space-y-2">{items.map((item, index) => <li className={row} key={index}>
    <h3 className="break-words text-sm font-bold">{mealLabels[item.meal]} · {item.food.name}</h3>
    <p className={sub}>{displayNutrition(item.portion)} servings of {displayNutrition(item.food.serving)} {item.food.unit}</p>
    {item.substitute && <p className={sub}>Alternative: {item.substitute.name}</p>}
    {item.notes && <p className={sub + " whitespace-pre-line"}>{item.notes}</p>}
  </li>)}</ul></div>;
}

function Plans({ props, data }: { props: Props; data: PlanData }) {
  const { gym, role, href, page, search } = props;
  const { plan } = data;
  const selected = plan?.selected;
  const action = (kind: NutritionActionKind) => saveNutrition.bind(null, gym, role, randomUUID(), kind);
  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,1.8fr)]">
    <section className={panel}>
      <PanelHeading title="Meal plans" icon={<BookOpen />} detail="Draft and publish rotations of up to seven days." />
      {data.plans.length === 0 && <Empty>No meal plans have been created.</Empty>}
      <ul className="space-y-2">{data.plans.slice(0, 12).map(item => <li key={item.id}>
        <Link className="block break-words rounded-xl border border-border px-4 py-3 hover:bg-sage-soft focus-visible:outline-2"
          href={url(href, { view: "plans", plan: item.id })} prefetch={false} aria-current={item.id === plan?.id ? "page" : undefined}>
          <span className="font-bold">{item.name}</span><span className={"block " + sub}>Version {item.version} · {item.published_at ? "Published" : "Draft"}</span>
        </Link>
      </li>)}</ul>
      <Pager href={href} params={{ view: "plans" }} page={page} hasNext={data.plans.length > 12} />
      {plan && <Button asChild variant="secondary"><Link prefetch={false} href={url(href, { view: "plans" })}>New plan</Link></Button>}
    </section>
    <div className="min-w-0 space-y-5">
      {plan && selected && <section className={panel}>
        <PanelHeading title={selected.name} icon={<BookOpen />} detail={`Version ${selected.version} · ${selected.published_at ? "Published" : "Draft"}`} />
        <nav className="flex flex-wrap gap-2" aria-label="Plan version history">{plan.versions.map(item => <Button key={item.version} asChild variant="secondary" size="sm">
          <Link prefetch={false} aria-current={selected.version === item.version ? "page" : undefined} href={url(href, { view: "plans", plan: plan.id, version: item.version })}>
            Version {item.version}
          </Link></Button>)}</nav>
        {Array.from({ length: selected.days }, (_, day) => <div key={day} className="space-y-2">
          <h3 className="font-bold text-sage-deep">Day {day + 1}</h3>
          <MealItems items={selected.items.filter(item => item.day === day + 1)} />
        </div>)}
        {!selected.published_at && selected.version === plan.latest && <NutritionForm action={action("publish")} label="Publish this version">
          <input type="hidden" name="id" value={plan.id} /><input type="hidden" name="version" value={selected.version} />
        </NutritionForm>}
        {selected.published_at && data.members.length > 0 && <NutritionForm action={action("assign")} label="Assign published plan">
          <input type="hidden" name="id" value={plan.id} /><input type="hidden" name="version" value={selected.version} />
          <div className="grid gap-3 sm:grid-cols-2">
            <NutritionField label="Member"><select required name="member_id" className={nutritionInput}>
              <option value="">Select a member</option>{data.members.map(member => <option key={member.id} value={member.id}>{member.full_name} · {member.member_number}</option>)}
            </select></NutritionField>
            <NutritionField label="Starts on"><input required name="day" type="date" className={nutritionInput} min={data.today} defaultValue={data.today} /></NutritionField>
          </div>
        </NutritionForm>}
        {plan.assignments.length > 0 && <div><h3 className="font-bold">Recent assignments</h3>
          <ul className={"mt-2 space-y-2 " + sub}>{plan.assignments.map(item => <li className={row} key={item.id}>{item.full_name} · {item.starts_on} · Version {item.version}</li>)}</ul>
        </div>}
      </section>}
      <section className={panel}>
        <PanelHeading title={plan ? "Draft a new version" : "Draft a meal plan"} icon={<CookingPot />}
          detail="Use general wellness guidance and a clear serving size. Saved versions retain their original estimates." />
        <PickerSearch href={href} view="plans" search={search} params={{ plan: plan?.id, version: selected?.version }} />
        {data.foods.length ? <PlanBuilder action={action("plan")} foods={data.foods} key={plan?.id + "-" + selected?.version} planId={plan?.id}
          version={plan?.latest ?? 0} name={selected?.name} days={selected?.days} items={selected?.items} />
          : <Empty>No matching active foods. Search the library or create a food to get started.</Empty>}
      </section>
    </div>
  </div>;
}

function Diary({ props, data }: { props: Props; data: DiaryData }) {
  const { gym, role, href, page, search } = props;
  const self = role === "member";
  const action = (kind: NutritionActionKind) => saveNutrition.bind(null, gym, role, randomUUID(), kind);
  const canLog = self && data.day <= data.today;
  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
    <section className={panel}>
      <PanelHeading title={self ? "Food diary" : "Member diary review"} icon={<CalendarDays />}
        detail="Review recorded portions, estimated nutrition, and the meal plan for a selected date." />
      <form action={href} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value="diary" />
        {!self && <NutritionField label="Assigned member"><select required name="member" defaultValue={data.member ?? ""} className={nutritionInput}>
          <option value="">Select a member</option>{data.members.map(member => <option value={member.id} key={member.id}>{member.full_name} · {member.member_number}</option>)}
        </select></NutritionField>}
        <NutritionField label="Diary date"><input name="day" required type="date" defaultValue={data.day} className={nutritionInput} /></NutritionField>
        <Button type="submit" variant="secondary" className="min-h-11">View date</Button>
      </form>
      {data.member ? <>
        {data.totals && <><Nutrients values={data.totals} /><p className={"flex items-center gap-2 " + sub}>
          <Droplet size={15} aria-hidden="true" /> Water logged: {displayNutrition(data.totals.water)} ml</p></>}
        {data.items.length === 0 && <Empty>No entries for this date.</Empty>}
        {[...nutritionMeals, "water" as const].map(meal => {
          const items = data.items.filter(item => item.meal === meal);
          return items.length > 0 && <section className="space-y-2" key={meal}>
            <h3 className="font-bold text-sage-deep">{mealLabels[meal]}</h3>
            <ul className="space-y-2">{items.map(item => <li className={row} key={item.id}>
              <p className="break-words text-sm font-bold">{item.food?.name ?? "Water"}</p>
              <p className={sub}>{displayNutrition(item.portion)} {item.food ? "servings" : "ml"}</p>
              {self && <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-sage-deep">Correct entry<span className="sr-only">: {item.food?.name ?? "Water"}</span></summary>
                <div className="space-y-2 pt-3">
                  <NutritionForm action={action("correct")} label="Save quantity" secondary>
                    <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} />
                    <input type="hidden" name="voided" value="false" />
                    <NutritionField label={item.food ? "Servings" : "Milliliters"}><Quantity name="portion" value={item.portion} /></NutritionField>
                  </NutritionForm>
                  <NutritionForm action={action("correct")} label="Remove from diary" secondary>
                    <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} />
                    <input type="hidden" name="voided" value="true" /><input type="hidden" name="portion" value={item.portion} />
                  </NutritionForm>
                </div>
              </details>}
            </li>)}</ul>
          </section>;
        })}
      </> : <Empty>{self ? "Your gym has not linked a customer record to your account." : "Select a currently assigned member to view their diary."}</Empty>}
    </section>
    <div className="min-w-0 space-y-5">
      {self && props.week!==undefined ? <section className={panel}>
        <PanelHeading title="Seven-day diary summary" icon={<CalendarDays aria-hidden="true" />}
          detail="Recorded portions and estimated nutrition through the selected date." />
        {!props.week ? <Empty>Weekly totals are currently unavailable.</Empty> : props.week.days_logged===0 ? <Empty>No entries in these seven days.</Empty> : <>
          <p className={sub}><time dateTime={props.week.from}>{props.week.from}</time> to <time dateTime={props.week.through}>{props.week.through}</time>
            {" · "}{props.week.days_logged} of 7 days with entries</p>
          <Nutrients values={props.week.totals} />
          <p className={sub}>Water logged: {displayNutrition(props.week.totals.water)} ml</p>
        </>}
      </section> : null}
      {canLog && data.member && <section className={panel}>
        <PanelHeading title="Log a meal" icon={<CookingPot />} detail="Enter what you had on the selected date." />
        <PickerSearch href={href} view="diary" search={search} params={{ day: data.day }} />
        {data.foods.length > 0 ? <NutritionForm action={action("log")} label="Log food">
          <input type="hidden" name="day" value={data.day} />
          <NutritionField label="Food"><select name="id" className={nutritionInput} required>
            <option value="">Select a food</option>{data.foods.map(food => <option key={food.id} value={food.id}>{food.name} · {food.serving} {food.unit}</option>)}
          </select></NutritionField>
          <div className="grid grid-cols-2 gap-3">
            <NutritionField label="Meal"><select name="meal" className={nutritionInput}>{nutritionMeals.map(meal => <option value={meal} key={meal}>{mealLabels[meal]}</option>)}</select></NutritionField>
            <NutritionField label="Servings"><Quantity name="portion" value="1" /></NutritionField>
          </div>
        </NutritionForm> : <Empty>No matching foods are available.</Empty>}
        {data.recent.length > 0 && <details><summary className="cursor-pointer font-semibold text-sage-deep">Quick-add recent foods</summary>
          <p className={sub + " mt-2"}>Adds one serving to Snacks for the selected date.</p>
          <ul className="mt-3 grid gap-2">{data.recent.map(food => <li key={food.id}>
            <NutritionForm action={action("log")} label={"Add " + food.name} secondary>
              <input type="hidden" name="day" value={data.day} /><input type="hidden" name="id" value={food.id} />
              <input type="hidden" name="meal" value="snack" /><input type="hidden" name="portion" value="1" />
            </NutritionForm>
          </li>)}</ul>
        </details>}
        <details><summary className="cursor-pointer font-semibold text-sage-deep">Log water</summary>
          <div className="mt-3"><NutritionForm action={action("log")} label="Log water" secondary>
            <input type="hidden" name="day" value={data.day} /><input type="hidden" name="id" value="" /><input type="hidden" name="meal" value="water" />
            <NutritionField label="Milliliters"><Quantity name="portion" value="250" /></NutritionField>
          </NutritionForm></div>
        </details>
      </section>}
      {data.member && <section className={panel}>
        <PanelHeading title={data.meal_plan?.name ?? "Assigned meal plan"} icon={<BookOpen />}
          detail={data.meal_plan ? `Version ${data.meal_plan.version} · Started ${data.meal_plan.starts_on}` : undefined} />
        {data.meal_plan ? <MealItems items={data.meal_plan.items} /> : <Empty>No plan is scheduled for this date.</Empty>}
        <h3 className="font-bold">Plan history</h3>
        {data.assignments.length ? <ul className="space-y-2">{data.assignments.slice(0, 12).map(item => <li key={item.id}>
          <Link prefetch={false} className="block break-words rounded-xl border border-border px-3 py-2 text-sm font-semibold hover:bg-sage-soft"
            href={url(href, { view: "diary", member: self ? null : data.member, day: item.starts_on })}>
            {item.name} · {item.starts_on} · Version {item.version}
          </Link>
        </li>)}</ul> : <Empty>No plan assignments yet.</Empty>}
        <Pager href={href} page={page} hasNext={data.assignments.length > 12}
          params={{ view: "diary", day: data.day, member: self ? null : data.member, q: search }} />
      </section>}
      {data.member && (!self || data.guidance.length > 0) && <section className={panel}>
        <PanelHeading title="Trainer guidance" icon={<BookOpen />} detail="General fitness and wellness education." />
        <ul className="space-y-2">{data.guidance.map(item => <li key={item.id} className={row + " whitespace-pre-line break-words text-sm"}>{item.note}</li>)}</ul>
        {!self && data.day <= data.today && <NutritionForm action={action("guidance")} label="Share guidance">
          <input type="hidden" name="member_id" value={data.member} /><input type="hidden" name="day" value={data.day} />
          <NutritionField label="Guidance"><textarea name="note" className={nutritionInput} maxLength={800} rows={3} required /></NutritionField>
        </NutritionForm>}
      </section>}
    </div>
  </div>;
}

export function NutritionWorkspace(props: Props) {
  const { view, href, role, data } = props;
  const navigation = [
    { view: "foods", label: "Food library", visible: true },
    { view: "plans", label: "Meal plans", visible: role !== "member" },
    { view: "diary", label: role === "member" ? "Food diary" : "Member diary review", visible: role !== "gym_admin" },
  ];
  // MOTION: Reveal the workspace once, with the shared reduced-motion treatment.
  return <OperationReveal className="mt-5 space-y-5">
    <nav aria-label="Nutrition sections" className="flex flex-wrap gap-2">
      {navigation.filter(item => item.visible).map(item => <Button asChild key={item.view} variant={view === item.view ? "primary" : "secondary"}>
        <Link prefetch={false} href={url(href, { view: item.view })} aria-current={view === item.view ? "page" : undefined}>{item.label}</Link>
      </Button>)}
    </nav>
    {view === "plans" && "plans" in data ? <Plans props={props} data={data} />
      : view === "diary" && "day" in data ? <Diary props={props} data={data} />
      : <FoodLibrary {...props} />}
    <p className={sub}>Nutrition estimates are for general wellness. For medical nutrition advice, speak to an appropriately qualified professional.</p>
  </OperationReveal>;
}
