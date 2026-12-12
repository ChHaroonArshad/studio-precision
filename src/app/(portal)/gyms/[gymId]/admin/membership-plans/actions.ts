"use server";

import { refresh, revalidatePath } from "next/cache";
import { z } from "zod";

import { requireGymRole } from "@/lib/auth/gym-access";
import { membershipPlansHref, parsePlanPrice, planCurrencyForeignKey, type PlanStatus } from "@/lib/membership-plans/catalogue";
import { readPlanCurrency } from "@/lib/membership-plans/read";

const creationFields = ["name", "description", "benefits", "duration", "customMonths", "price", "reviewedCurrency", "status"] as const;
const createFields = new Set<string>(creationFields);
const statusSchema = z.enum(["active", "inactive"]);
const creationSchema = z.object({
  name: z.string().trim().min(1, "Enter a plan name.")
    .refine((name) => Array.from(name).length <= 100, "Use 100 characters or fewer.")
    .refine((name) => !/\p{Cc}/u.test(name), "Remove control characters from the plan name."),
  description: z.string().trim().refine((description) => Array.from(description).length <= 1000, "Use 1,000 characters or fewer."),
  benefits: z.string().transform((value) => value.split(/\r?\n/).map((line)=>line.trim()).filter(Boolean))
    .refine((items) => items.length<=8 && items.every((item) => Array.from(item).length<=160 && !/\p{Cc}/u.test(item)),
      "Enter up to eight benefits, with no more than 160 characters per line."),
  duration: z.enum(["1", "3", "12", "custom"], { error: "Choose a duration." }),
  customMonths: z.string(),
  status: z.enum(["active", "inactive"], { error: "Choose a status." }),
});

export type CreatePlanValues = Record<(typeof creationFields)[number], string>;
export type CreatePlanState =
  | { status: "idle" }
  | { status: "error"; message: string; errors?: Partial<CreatePlanValues>; values?: CreatePlanValues }
  | { status: "success"; message: string };
export type PlanStatusState = { status: "idle" } | { status: "error" | "success"; message: string };
export type PlanPresentation = { name:string; description:string };

export async function editMembershipPlan(gymId:string,planId:string,updatedAt:string,
  _state:PlanStatusState,form:FormData):Promise<PlanStatusState> {
  refresh();
  const access=await requireGymRole(gymId,"gym_admin");
  if (access.kind!=="authorized") return {status:"error",message:"Gym Admin access is required to edit a plan."};
  const fields=["name","description"] as const;
  if (!z.uuid().safeParse(planId).success || !z.iso.datetime({offset:true}).safeParse(updatedAt).success
    || fields.some(key=>form.getAll(key).length!==1)
    || [...form.keys()].some(key=>!fields.some(field=>field===key) && !key.startsWith("$ACTION_"))) {
    return {status:"error",message:"Reopen the catalogue and try again."};
  }
  const input=creationSchema.pick({name:true,description:true})
    .safeParse(Object.fromEntries(fields.map(field=>[field,form.get(field)])));
  if (!input.success) return {status:"error",message:input.error.issues[0]?.message??"Review the plan details."};
  const gym=access.membership.gymId;
  try {
    const {count,error}=await access.supabase.from("membership_plans").update({
      name:input.data.name,description:input.data.description||null,
    },{count:"exact"}).eq("gym_id",gym).eq("id",planId).eq("updated_at",updatedAt);
    if(error?.code==="23505") return {status:"error",message:"An active plan already uses this name."};
    if(error || count!==1) return {status:"error",message:"The plan changed or could not be saved. Reload the catalogue before trying again."};
  } catch {
    return {status:"error",message:"The plan change could not be confirmed. Reload the catalogue before trying again."};
  }
  revalidatePath(membershipPlansHref(gym));
  return {status:"success",message:"Plan details saved. Existing membership terms keep their original plan name."};
}

export async function createMembershipPlan(gymId: string, _previous: CreatePlanState, formData: FormData): Promise<CreatePlanState> {
  function fail(message: string, details?: { errors?: Partial<CreatePlanValues>; values?: CreatePlanValues }): CreatePlanState {
    refresh();
    return { status: "error", message, ...details };
  }

  if (typeof gymId !== "string") return fail("Gym Admin access is required to create a plan.");
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return fail(access.kind === "forbidden"
    ? "Gym Admin access is required to create a plan."
    : "We couldn’t verify gym access. Try again.");

  if (!(formData instanceof FormData)) return fail("Reopen the catalogue and try again.");
  const entries = new Map<string, string>();
  for (const [name, value] of formData) {
    if (name.startsWith("$ACTION_")) continue;
    if (!createFields.has(name) || entries.has(name) || typeof value !== "string" || value.length > 3000) {
      return fail("This submission contains unsupported fields. Reopen the catalogue and try again.");
    }
    entries.set(name, value);
  }

  const values: CreatePlanValues = {
    name: entries.get("name") ?? "",
    description: entries.get("description") ?? "",
    benefits: entries.get("benefits") ?? "",
    duration: entries.get("duration") ?? "",
    customMonths: entries.get("customMonths") ?? "",
    price: entries.get("price") ?? "",
    reviewedCurrency: entries.get("reviewedCurrency") ?? "",
    status: entries.get("status") ?? "",
  };
  const { membership, supabase } = access;
  const currency = await readPlanCurrency(supabase, membership.gymId);
  if (currency.kind !== "ready") return fail(currency.kind === "unconfigured"
    ? "Set the gym’s currency in Gym Settings before creating plans."
    : "We couldn’t confirm the gym’s currency. Try again.", { values });
  if (values.reviewedCurrency !== currency.code) {
    return fail("The gym’s currency changed. Review the price in the current currency and submit again.");
  }

  const parsed = creationSchema.safeParse(values);
  const errors: Partial<CreatePlanValues> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === "string" && createFields.has(field)) errors[field as keyof CreatePlanValues] ??= issue.message;
    }
  }
  const price = parsePlanPrice(values.price, currency.digits);
  if (price === null) {
    errors.price = currency.digits === 0 ? "Enter a positive whole amount within the price limit."
      : `Enter a positive amount within the price limit, with up to ${currency.digits} decimal places.`;
  }
  const custom = values.customMonths.trim();
  if (values.duration === "custom" && !/^(?:[1-9]|[1-5][0-9]|60)$/.test(custom)) errors.customMonths = "Enter 1 to 60 whole months.";
  if (!parsed.success || price === null || errors.customMonths) return fail("Review the highlighted fields.", { values, errors });

  try {
    const { data: input } = parsed;
    const { error, status } = await supabase.from("membership_plans").insert({
      gym_id: membership.gymId,
      name: input.name,
      description: input.description || null,
      ...(input.benefits.length ? { benefits: input.benefits } : {}),
      duration_months: Number(input.duration === "custom" ? custom : input.duration),
      price_minor: price,
      currency: currency.code,
      currency_minor_digits: currency.digits,
      status: input.status,
    }, { defaultToNull: false });

    if (error?.code === "23505") return fail("An active plan with this name already exists.", {
      values, errors: { name: "Choose a different name, save this plan as inactive, or deactivate the existing plan." },
    });
    if (error?.code === "23503" && error.message.includes(planCurrencyForeignKey)) {
      return fail("The gym’s currency changed. Review the price in the current currency and submit again.");
    }
    if (error?.code === "PGRST204" && input.benefits.length) {
      return fail("Saving plan benefits is awaiting database activation.", { values });
    }
    if (error?.code === "42501") {
      return fail("Plan creation is unavailable. Your gym access, currency, or database permissions may have changed.", { values });
    }
    if (error || status !== 201) return fail("We couldn’t confirm the save. Check the catalogue before trying again.", { values });
  } catch {
    return fail("We couldn’t confirm the save. Check the catalogue before trying again.", { values });
  }
  revalidatePath(membershipPlansHref(membership.gymId));
  return { status: "success", message: "Membership plan created." };
}

export async function changeMembershipPlanStatus(
  gymId: string,
  planId: string,
  previousStatus: PlanStatus,
  updatedAt: string,
  _previous: PlanStatusState,
  formData: FormData,
): Promise<PlanStatusState> {
  function fail(message: string): PlanStatusState {
    refresh();
    return { status: "error", message };
  }

  if (typeof gymId !== "string") return fail("Gym Admin access is required to change a plan.");
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return fail("We couldn’t verify Gym Admin access to this plan.");
  if (!z.uuid().safeParse(planId).success || !statusSchema.safeParse(previousStatus).success
    || !z.iso.datetime({ offset: true }).safeParse(updatedAt).success || !(formData instanceof FormData)
    || [...formData.keys()].some((field) => !field.startsWith("$ACTION_"))) {
    return fail("This submission is invalid. Reload the catalogue and try again.");
  }

  const nextStatus: PlanStatus = previousStatus === "active" ? "inactive" : "active";
  const { membership, supabase } = access;
  try {
    const { count, error } = await supabase.from("membership_plans").update({ status: nextStatus }, { count: "exact" })
      .eq("gym_id", membership.gymId).eq("id", planId).eq("status", previousStatus).eq("updated_at", updatedAt);
    if (error?.code === "23505" && nextStatus === "active") {
      return fail("An active plan already uses this name. Deactivate that plan before reactivating this one.");
    }
    if (error?.code === "42501") return fail("Changing plan status is unavailable. Your gym access or database permissions may have changed.");
    if (error || count === null || count > 1) return fail("We couldn’t confirm the status change. Check the catalogue before retrying.");
    if (count === 0) return fail("This plan changed or is unavailable. Review the catalogue before trying again.");
  } catch {
    return fail("We couldn’t confirm the status change. Check the catalogue before retrying.");
  }
  revalidatePath(membershipPlansHref(membership.gymId));
  return { status: "success", message: nextStatus === "active" ? "Plan activated." : "Plan deactivated." };
}
