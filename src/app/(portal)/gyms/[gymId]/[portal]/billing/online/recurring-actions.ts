"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { BillingFormState } from "@/app/(portal)/gyms/[gymId]/[portal]/billing/actions";
import { gymPortalHref } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { simulatorAvailable } from "@/lib/payments/simulator";

export async function saveRecurringConsent(gym: string, change: {term: string} | {consent: string},
  _previous: BillingFormState, form: FormData): Promise<BillingFormState> {
  const unavailable = { status:"error", message:"Simulation consent is unavailable. Reload before trying again." } as const;
  if (!simulatorAvailable() || !z.uuid().safeParse(gym).success) return unavailable;
  const input = z.union([z.strictObject({ term:z.uuid() }),z.strictObject({ consent:z.uuid() })]).safeParse(change);
  if (!input.success || form.getAll("confirm").length!==1 || form.get("confirm")!=="yes" ||
    [...form.keys()].some(key=>key!=="confirm"&&!key.startsWith("$ACTION_"))) {
    return {status:"error",message:"Confirm your choice before saving."};
  }
  const access = await requireGymRole(gym,"member");
  if (access.kind!=="authorized") return unavailable;
  const term = "term" in input.data ? input.data.term : null;
  const consent = "consent" in input.data ? input.data.consent : null;
  const {data,error}=await access.supabase.rpc("save_synthetic_recurring_consent", {
    p_gym:access.membership.gymId,p_term:term,p_consent:consent,p_terms:term ? "simulation-v1" : null,
  });
  if (error) return unavailable;
  if (data==="limited") return {status:"error",message:"Please wait before trying again."};
  if (data==="stale" || data==="already_active") return {status:"error",message:"The consent state changed. Reload this page."};
  if (data!=="accepted" && data!=="withdrawn") return unavailable;
  revalidatePath(gymPortalHref(access.membership.gymId,"member")+"/billing/online");
  return {status:"success",message:data==="accepted" ? "Simulation consent recorded." : "Simulation consent withdrawn."};
}
