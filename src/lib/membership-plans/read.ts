import "server-only";

import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";

import { maxPlanPriceMinor, planCurrencyDigits, planPageSize } from "./catalogue";

type Supabase = AuthenticatedUser["supabase"];

const decimalPrice = z.union([
  z.number().int().min(1).max(maxPlanPriceMinor).transform(String),
  z.string().regex(/^[1-9][0-9]{0,11}$/),
]);
const rowSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  duration_months: z.number().int().min(1).max(60),
  price_minor: decimalPrice,
  currency: z.string().regex(/^[A-Z]{3}$/),
  currency_minor_digits: z.number().int().min(0).max(3),
  status: z.enum(["active", "inactive"]),
  updated_at: z.iso.datetime({ offset: true }),
});

export type MembershipPlan = z.infer<typeof rowSchema>;

export async function readPlanCurrency(supabase: Supabase, gymId: string) {
  try {
    const { data, error } = await supabase.from("gym_settings").select("currency").eq("gym_id", gymId).maybeSingle();
    if (error) return { kind: "unavailable" } as const;
    if (data === null) return { kind: "unconfigured" } as const;
    if (typeof data.currency !== "string") return { kind: "unavailable" } as const;
    const digits = planCurrencyDigits(data.currency);
    return digits === null ? { kind: "unavailable" } as const : { kind: "ready", code: data.currency, digits } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export async function readPlanPage(supabase: Supabase, gymId: string, page: number) {
  const start = (page - 1) * planPageSize;
  try {
    const { data, error } = await supabase.from("membership_plans")
      .select("id,name,description,duration_months,price_minor,currency,currency_minor_digits,status,updated_at")
      .eq("gym_id", gymId).order("name").order("id").range(start, start + planPageSize);
    if (error) {
      return { kind: ["PGRST205", "42P01", "42501"].includes(error.code) ? "pending" : "unavailable" } as const;
    }
    const plans = z.array(rowSchema).safeParse(data);
    if (!plans.success) return { kind: "unavailable" } as const;
    return { kind: "ready", plans: plans.data.slice(0, planPageSize), hasNext: plans.data.length > planPageSize } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
