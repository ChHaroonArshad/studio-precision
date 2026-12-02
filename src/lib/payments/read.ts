import "server-only";
import { z } from "zod";

import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { precision } from "@/lib/billing/model";

const attempt = z.object({
  id: z.uuid(), term_id: z.uuid(), amount_minor: z.string().regex(/^[1-9]\d{0,11}$/),
  currency: z.string().regex(/^[A-Z]{3}$/), digits: precision,
  state: z.enum(["initiated", "pending", "authorized", "settled", "failed", "cancelled", "refunded", "disputed"]),
  reconciliation: z.enum(["pending", "matched", "review"]), receipt_id: z.uuid().nullable(),
  created_at: z.iso.datetime({ offset: true }), created_on: z.iso.date(), plan_name: z.string(),
  provider: z.enum(["safepay", "simulator"]), member_name: z.string().nullable(),
  refund_state: z.enum(["requested", "confirmed"]).nullable(), refund_receipt_id: z.uuid().nullable(),
  provider_transaction: z.string().nullable(), disputes: z.number().int().nonnegative().nullable(),
});
const board = z.object({
  connected: z.boolean(), attempts: z.array(attempt),
  preference: z.object({ opted_in: z.boolean(), next_review_on: z.iso.date().nullable() }).nullable(),
});
export type CheckoutAttempt = z.infer<typeof attempt>;
export const onlinePaymentPageSize = 12;

export async function readOnlinePayments(supabase: AuthenticatedUser["supabase"], gym: string,
  filter: { selected: string | null; search: string; from: string | null; to: string | null; page: number }) {
  try {
    const { data, error } = await supabase.rpc("read_online_payments", {
      gym, selected: filter.selected, search: filter.search, start_on: filter.from, end_on: filter.to,
      page_offset: (filter.page - 1) * onlinePaymentPageSize,
    });
    if (error) {
      const kind = ["PGRST202", "42883", "42P01"].includes(error.code) ? "pending" : "unavailable";
      return { kind } as const;
    }
    const parsed = board.safeParse(data);
    return parsed.success ? { kind: "ready", data: parsed.data } as const : { kind: "unavailable" } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
