import "server-only";
import { z } from "zod";

import type { PaymentGateway } from "./protocol";

const origin = "https://sandbox.api.getsafepay.com";
const trackerId = z.string().regex(/^track_[0-9a-f-]{36}$/);
const passportResponse = z.object({ data: z.string().min(1).max(4096) });
const trackerResponse = z.object({ data: z.object({ tracker: z.object({
  token: trackerId,
  client: z.string(),
  environment: z.literal("sandbox"),
  state: z.string().regex(/^[A-Z_]{5,64}$/),
  purchase_totals: z.object({ quote_amount: z.object({ currency: z.literal("PKR"), amount: z.number().int().positive() }) }),
}) }) });

/**
 * Candidate transport from the Safepay Express Checkout specification.
 * This factory has no caller in the application while sandbox pairing and event mapping remain unverified.
 */
export function createSafepaySandbox(config: {
  merchant: string; merchantKey: string; merchantSecret: string; appOrigin: string; returnPath: string;
}): PaymentGateway {
  const app = new URL(config.appOrigin);
  const returnUrl = new URL(config.returnPath, app);
  if (app.protocol !== "https:" || app.origin !== returnUrl.origin || returnUrl.username || returnUrl.password
    || !config.merchant || !config.merchantKey || !config.merchantSecret) throw new Error("Safepay sandbox configuration is unavailable.");

  async function call<T>(path: string, parse: z.ZodType<T>, body?: object) {
    const response = await fetch(new URL(path, origin), {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", "X-SFPY-MERCHANT-SECRET": config.merchantSecret },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Safepay sandbox did not confirm the request.");
    return parse.parse(await response.json());
  }

  return {
    async createCheckout(request) {
      if (request.merchant !== config.merchant || request.currency !== "PKR" || !/^[1-9]\d{0,11}$/.test(request.amount)
        || !/^[A-Za-z0-9_-]{1,96}$/.test(request.transaction)) throw new Error("Checkout terms are unsupported.");
      const { data: { tracker } } = await call("/order/payments/v3/", trackerResponse, {
        merchant_api_key: config.merchantKey, intent: "CYBERSOURCE", mode: "payment", entry_mode: "raw",
        currency: "PKR", amount: Number(request.amount), metadata: { order_id: request.transaction }, include_fees: false,
      });
      if (tracker.client !== config.merchantKey || tracker.purchase_totals.quote_amount.amount !== Number(request.amount)) {
        throw new Error("Safepay sandbox response did not match checkout terms.");
      }
      const { data: passport } = await call("/client/passport/v1/token", passportResponse, {});
      const checkout = new URL("/checkout/pay", origin);
      checkout.search = new URLSearchParams({
        tracker: tracker.token, tbt: passport, environment: "sandbox", source: "hosted",
        redirect_url: returnUrl.href, cancel_url: returnUrl.href,
      }).toString();
      return { transaction: tracker.token, redirect: checkout };
    },
  };
}
