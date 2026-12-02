import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const paymentEventKind = z.enum(["pending", "authorized", "settled", "failed", "cancelled", "refunded", "disputed"]);
const reference = z.string().regex(/^[A-Za-z0-9_-]{1,96}$/);
export const transportEnvelope = z.object({
  merchant: reference,
  transaction: reference,
  amount: z.string().regex(/^[1-9]\d{0,11}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export const verifiedPaymentEvent = transportEnvelope.strict().extend({ event: reference, kind: paymentEventKind });
export type VerifiedPaymentEvent = z.infer<typeof verifiedPaymentEvent>;
export type PaymentEvidence = { body: Buffer; signature: string | null; timestamp: string | null };
export type CheckoutRequest = z.infer<typeof transportEnvelope>;

export interface PaymentGateway {
  createCheckout(request: CheckoutRequest): Promise<{ transaction: string; redirect: URL | null }>;
  verifyNotification?(evidence: PaymentEvidence): VerifiedPaymentEvent | null;
  retrieveStatus?(transaction: string): Promise<{ transaction: string; providerState: string }>;
  requestRefund?(transaction: string): Promise<void>;
}

function equalHex(expected: string, actual: string | null) {
  if (!actual || actual.length !== expected.length || !/^[a-f\d]+$/i.test(actual)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}

export function signSimulatorEvent(secret: string, timestamp: string, body: Buffer) {
  return createHmac("sha256", secret).update(timestamp + ".").update(body).digest("hex");
}

export function verifySimulatorEvent(secret: string, evidence: PaymentEvidence, now = Date.now()): VerifiedPaymentEvent | null {
  const { body, signature, timestamp } = evidence;
  if (!timestamp || !/^\d{10}$/.test(timestamp) || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) return null;
  if (!equalHex(signSimulatorEvent(secret, timestamp, body), signature)) return null;
  try {
    const parsed = verifiedPaymentEvent.safeParse(JSON.parse(body.toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Safepay Express Checkout merchant notifications. Raast uses a separate protocol.
// Normalizing an authenticated payload requires the merchant's sandbox event contract.
export function verifySafepayMerchantSignature(secret: string, body: Buffer, signature: string | null) {
  return secret.length > 0 && equalHex(createHmac("sha512", secret).update(body).digest("hex"), signature);
}
