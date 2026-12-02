"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import type { BillingFormState } from "../actions";
import { requireGymRole } from "@/lib/auth/gym-access";
import { billingHref } from "@/lib/billing/model";
import { transportEnvelope } from "@/lib/payments/protocol";
import { dispatchSimulatorEvent, simulatorAvailable, simulatorOutcome } from "@/lib/payments/simulator";

const command = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("checkout"), term: z.uuid(), request: z.uuid() }),
  z.strictObject({ kind: z.literal("simulate"), attempt: z.uuid(), refund: z.boolean() }),
  z.strictObject({ kind: z.literal("refund"), attempt: z.uuid() }),
  z.strictObject({ kind: z.literal("preference"), enabled: z.boolean() }),
]);
type Command = z.infer<typeof command>;
const success = (message: string) => ({ status: "success", message } as const);
const failure = (message: string) => ({ status: "error", message } as const);
const invalid = failure("Check the selected option and try again.");
const unavailable = failure("The payment operation could not be confirmed. Refresh the history before retrying.");

export async function onlinePaymentAction(gymId: string, requested: Command, _state: BillingFormState, form: FormData): Promise<BillingFormState> {
  const input = command.safeParse(requested);
  if (!input.success || typeof gymId !== "string" || !(form instanceof FormData)) return invalid;
  const operation = input.data;
  const entries = [...form.entries()].filter(([key]) => !key.startsWith("$ACTION_"));
  const role = operation.kind === "refund" || (operation.kind === "simulate" && operation.refund) ? "gym_admin" : "member";
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return failure("This payment operation is unavailable for your account.");
  const gym = access.membership.gymId;
  const base = billingHref(gym, role);
  const page = base + "/online";
  const refresh = () => {
    revalidatePath(base);
    revalidatePath(page);
  };
  const { supabase } = access;
  let checkout: string | undefined;
  try {
    if (operation.kind === "simulate") {
      const outcome = simulatorOutcome.safeParse(form.get("outcome"));
      if (entries.length !== 1 || !outcome.success || (outcome.data === "refunded") !== operation.refund) return invalid;
      if (!simulatorAvailable()) return failure("The local simulator is disabled.");
      const { data, error } = await supabase.rpc("simulator_payment_details", { gym, attempt: operation.attempt, refund: operation.refund });
      const details = transportEnvelope.safeParse(data);
      if (error || !details.success) return unavailable;
      const result = await dispatchSimulatorEvent(details.data, outcome.data);
      refresh();
      if (!result) return failure("The response timed out or was unavailable. Check your payment status before retrying.");
      if (result === "settled") return success("Verified settlement received. Your receipt is ready.");
      if (result === "refunded") return success("Verified refund received. Billing history includes the reversal.");
      if (result === "review") return success("The notification was recorded for reconciliation review.");
      return success("Notification processed. See the latest status below.");
    }
    if (entries.length !== 1 || form.get("confirm") !== (operation.kind === "checkout" ? "simulator" : "yes")) return invalid;
    if (operation.kind === "checkout") {
      if (!simulatorAvailable()) return failure("Online checkout is unavailable for this environment.");
      const { data, error } = await supabase.rpc("start_checkout", { gym, term: operation.term, request: operation.request });
      const id = z.uuid().safeParse(data);
      if (error || !id.success) return failure("Checkout could not start. Verify the obligation is still outstanding and a method is available.");
      checkout = id.data;
    } else if (operation.kind === "refund") {
      if (!simulatorAvailable()) return failure("Refund requests through this workspace are unavailable.");
      const { data, error } = await supabase.rpc("request_online_refund", { gym, attempt: operation.attempt });
      if (error || data !== true) return unavailable;
      refresh();
      return success("Full refund requested. The ledger changes only after confirmed provider evidence.");
    } else {
      const { data, error } = await supabase.rpc("set_online_preference", { gym, enabled: operation.enabled });
      if (error || data !== true) return unavailable;
      refresh();
      return success(operation.enabled ? "Renewal review preference saved. No automatic charges are enabled." : "Renewal review preference cancelled.");
    }
  } catch {
    return unavailable;
  }
  redirect(page + "?attempt=" + checkout);
}
