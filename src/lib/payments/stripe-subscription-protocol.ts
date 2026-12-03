import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const stripeApiVersion = "2026-11-18.endive";
const connectedAccount = z.string().regex(/^acct_[A-Za-z0-9]{6,64}$/);
const stripeCustomer = z.string().regex(/^cus_[A-Za-z0-9]{6,64}$/);
const stripePrice = z.string().regex(/^price_[A-Za-z0-9]{6,64}$/);
const stripeIntent = z.string().regex(/^pi_[A-Za-z0-9]{6,64}$/);
const stripeCharge = z.string().regex(/^ch_[A-Za-z0-9]{6,64}$/);
const stripeInvoice = z.string().regex(/^in_[A-Za-z0-9]{6,64}$/);
const stripeSubscription = z.string().regex(/^sub_[A-Za-z0-9]{6,64}$/);
const paymentAmount = z.string().regex(/^[1-9]\d{0,11}$/);
const currency = z.enum(["PKR", "USD", "EUR", "GBP", "JPY"]);
const exactLedgerPrecision = (terms: { currency: z.infer<typeof currency>; currencyMinorDigits: number }) =>
  terms.currencyMinorDigits === (terms.currency === "JPY" ? 0 : 2);
const providerCurrency = z.string().regex(/^[a-z]{3}$/).transform(value => value.toUpperCase());
const minorUnits = z.int().positive().max(999_999_999_999).transform(String);
const unixTime = z.int().nonnegative();
const supportedEvents = {
  "checkout.session.completed": "cs_test_",
  "checkout.session.expired": "cs_test_",
  "customer.subscription.created": "sub_",
  "customer.subscription.updated": "sub_",
  "customer.subscription.deleted": "sub_",
  "customer.subscription.paused": "sub_",
  "customer.subscription.resumed": "sub_",
  "invoice.finalized": "in_",
  "invoice.payment_failed": "in_",
  "invoice.payment_action_required": "in_",
  "invoice.paid": "in_",
  "invoice.voided": "in_",
  "invoice_payment.paid": "inpay_",
  "refund.created": "re_",
  "refund.updated": "re_",
  "charge.dispute.created": "dp_",
  "charge.dispute.closed": "dp_",
} as const;

const envelope = z.object({
  object: z.literal("event"),
  id: z.string().regex(/^evt_[A-Za-z0-9]{6,64}$/),
  type: z.enum(Object.keys(supportedEvents) as (keyof typeof supportedEvents)[]),
  account: connectedAccount,
  api_version: z.literal(stripeApiVersion),
  created: unixTime,
  livemode: z.literal(false),
  data: z.object({ object: z.object({ id: z.string().regex(/^(?:cs_test|sub|in|inpay|re|dp)_[A-Za-z0-9]{6,64}$/) }) }),
}).refine(event => event.data.object.id.startsWith(supportedEvents[event.type]));

// The account and rotating secrets come from the same approved endpoint configuration.
// A verified event schedules reconciliation. It never authorizes a ledger write on its own.
export function verifySubscriptionEvent(raw: Uint8Array, header: string | null,
  endpoint: { expectedAccount: string; secrets: readonly string[] }, nowSeconds: number) {
  const { expectedAccount, secrets } = endpoint;
  if (!raw.byteLength || raw.byteLength > 1024 * 1024 || !header || header.length > 4096
    || !unixTime.safeParse(nowSeconds).success || !connectedAccount.safeParse(expectedAccount).success
    || !secrets.length || secrets.length > 2 || secrets.some(secret => !/^whsec_[A-Za-z0-9]{16,200}$/.test(secret))) return null;
  const parts = header.split(",").map(part => part.trim());
  const timestamps = parts.filter(part => part.startsWith("t="));
  if (timestamps.length !== 1 || !/^t=\d{1,12}$/.test(timestamps[0])) return null;
  const timestamp = timestamps[0].slice(2);
  if (Math.abs(Number(timestamp) - nowSeconds) > 300) return null;
  const signatures = parts.flatMap(part => /^v1=[a-f0-9]{64}$/i.test(part) ? [Buffer.from(part.slice(3), "hex")] : []);
  if (!signatures.length) return null;
  let authentic = false;
  for (const secret of secrets) {
    const expected = createHmac("sha256", secret).update(timestamp + ".").update(raw).digest();
    for (const signature of signatures) authentic = timingSafeEqual(expected, signature) || authentic;
  }
  if (!authentic) return null;
  try {
    const parsed = envelope.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
    return parsed.success && parsed.data.account === expectedAccount && parsed.data.created <= nowSeconds + 300
      ? parsed.data : null;
  } catch {
    return null;
  }
}

const checkoutBinding = z.strictObject({
  gym: z.uuid(), member: z.uuid(), consent: z.uuid(), request: z.uuid(),
  domain: z.literal("gym_membership"), approved: z.literal(true), mode: z.literal("sandbox"),
  account: connectedAccount, customer: stripeCustomer, price: stripePrice, currency, amount: paymentAmount,
  durationMonths: z.int().min(1).max(60), currencyMinorDigits: z.int(),
}).refine(exactLedgerPrecision);
const recurringPrice = z.object({
  object: z.literal("price"), id: stripePrice, livemode: z.literal(false), active: z.literal(true),
  currency: providerCurrency, unit_amount: minorUnits, type: z.literal("recurring"), billing_scheme: z.literal("per_unit"),
  custom_unit_amount: z.null(), transform_quantity: z.null(),
  recurring: z.object({ interval: z.enum(["month", "year"]), interval_count: z.int().min(1).max(60),
    usage_type: z.literal("licensed"), trial_period_days: z.null() }),
});
const allowedOrigin = z.url().refine(value => {
  const url = new URL(value);
  return !url.username && !url.password && !url.hash && !url.search && url.pathname==="/"
    && (url.protocol==="https:" || (url.protocol==="http:" && ["127.0.0.1","localhost","[::1]"].includes(url.hostname)));
});

const workspaceUrl = (gym: string, origin: string) =>
  new URL(`/gyms/${gym}/member/billing/online`, allowedOrigin.parse(origin));

function stripeHeaders(account: string, request?: string) {
  return { "Stripe-Version": stripeApiVersion, "Stripe-Account": account,
    ...(request && { "Idempotency-Key": `studio-membership-${request}`, "Content-Type": "application/x-www-form-urlencoded" }) };
}

export function subscriptionCheckout(binding: unknown, origin: string, provider: { account: string; price: unknown }) {
  const consent = checkoutBinding.parse(binding);
  const price = recurringPrice.parse(provider.price);
  const months = price.recurring.interval_count * (price.recurring.interval === "year" ? 12 : 1);
  if (provider.account !== consent.account || price.id !== consent.price || price.currency !== consent.currency
    || price.unit_amount !== consent.amount || months !== consent.durationMonths) {
    throw new Error("The sandbox price does not match the approved subscription terms.");
  }
  const workspace = workspaceUrl(consent.gym, origin);
  const body = new URLSearchParams({
    mode: "subscription", customer: consent.customer, currency: consent.currency.toLowerCase(),
    billing_address_collection: "auto",
    "automatic_tax[enabled]": "false", "adaptive_pricing[enabled]": "false", allow_promotion_codes: "false",
    "line_items[0][price]": consent.price, "line_items[0][quantity]": "1",
    success_url: new URL("?subscription=awaiting-confirmation", workspace).href,
    cancel_url: workspace.href,
    "subscription_data[metadata][studio_consent]": consent.consent,
    "subscription_data[metadata][studio_domain]": consent.domain,
    client_reference_id: consent.consent,
  });
  return { url: "https://api.stripe.com/v1/checkout/sessions", method: "POST" as const, body,
    headers: stripeHeaders(consent.account, consent.request) };
}

const sandboxSubscription = z.strictObject({
  domain: z.literal("gym_membership"), mode: z.literal("sandbox"), account: connectedAccount,
  customer: stripeCustomer, subscription: stripeSubscription,
});

export function subscriptionCancellation(binding: unknown) {
  const approved = sandboxSubscription.extend({ request: z.uuid(),
    cancellation: z.literal("period_end"), approved: z.literal(true) }).parse(binding);
  return { url: `https://api.stripe.com/v1/subscriptions/${approved.subscription}`, method: "POST" as const,
    headers: stripeHeaders(approved.account, approved.request), body: new URLSearchParams({
      cancel_at_period_end: "true", proration_behavior: "none",
    }) };
}

export function subscriptionPaymentMethodPortal(binding: unknown, origin: string) {
  const approved = sandboxSubscription.extend({ gym: z.uuid(), request: z.uuid(),
    configuration: z.string().regex(/^bpc_[A-Za-z0-9]{6,64}$/), approved: z.literal(true) }).parse(binding);
  return { url: "https://api.stripe.com/v1/billing_portal/sessions", method: "POST" as const,
    headers: stripeHeaders(approved.account, approved.request), body: new URLSearchParams({
      configuration: approved.configuration, customer: approved.customer,
      "flow_data[type]": "payment_method_update", return_url: workspaceUrl(approved.gym, origin).href,
    }) };
}

const invoiceBinding = z.strictObject({
  account: connectedAccount, customer: stripeCustomer, subscription: stripeSubscription, price: stripePrice,
  invoice: stripeInvoice, periodStart: unixTime, periodEnd: unixTime, currency, amount: paymentAmount,
  obligation: z.uuid(), domain: z.literal("gym_membership"), currencyMinorDigits: z.int(),
}).refine(exactLedgerPrecision);
const zero = z.literal(0);
const noAdjustments = z.tuple([]);
const invoiceLine = z.object({
  object: z.literal("line_item"), livemode: z.literal(false), amount: minorUnits, currency: providerCurrency,
  quantity: z.literal(1), discount_amounts: noAdjustments, taxes: noAdjustments,
  period: z.object({ start: unixTime, end: unixTime }),
  pricing: z.object({ type: z.literal("price_details"), price_details: z.object({ price: stripePrice }) }),
  parent: z.object({ type: z.literal("subscription_item_details"), subscription_item_details: z.object({
    proration: z.literal(false), subscription: stripeSubscription,
  }) }),
});
const invoicePayment = z.object({
  object: z.literal("invoice_payment"), invoice: stripeInvoice, livemode: z.literal(false), status: z.literal("paid"),
  amount_paid: minorUnits, currency: providerCurrency,
  payment: z.object({ type: z.literal("payment_intent"), payment_intent: stripeIntent }),
});
const confirmedInvoice = z.object({
  object: z.literal("invoice"), livemode: z.literal(false), status: z.literal("paid"), id: stripeInvoice,
  collection_method: z.literal("charge_automatically"), billing_reason: z.enum(["subscription_create", "subscription_cycle"]),
  customer: stripeCustomer, currency: providerCurrency, amount_paid: minorUnits, total: minorUnits,
  amount_paid_off_stripe: zero, amount_remaining: zero, amount_overpaid: zero, starting_balance: zero,
  pre_payment_credit_notes_amount: zero, post_payment_credit_notes_amount: zero,
  total_discount_amounts: noAdjustments, total_taxes: noAdjustments,
  parent: z.object({ type: z.literal("subscription_details"), subscription_details: z.object({ subscription: stripeSubscription }) }),
  lines: z.object({ object: z.literal("list"), data: z.tuple([invoiceLine]), has_more: z.literal(false) }),
  payments: z.object({ object: z.literal("list"), data: z.tuple([invoicePayment]), has_more: z.literal(false) }),
});
const confirmedIntent = z.object({
  object: z.literal("payment_intent"), livemode: z.literal(false), status: z.literal("succeeded"), id: stripeIntent,
  customer: stripeCustomer, currency: providerCurrency, amount_received: minorUnits, latest_charge: stripeCharge,
});
const confirmedCharge = z.object({
  object: z.literal("charge"), livemode: z.literal(false), status: z.literal("succeeded"), id: stripeCharge,
  paid: z.literal(true), captured: z.literal(true), disputed: z.literal(false), refunded: z.literal(false),
  amount_refunded: zero, amount_captured: minorUnits, currency: providerCurrency,
  payment_intent: stripeIntent, customer: stripeCustomer, transfer_data: z.null(),
});

// Pass responses from authenticated Stripe reads using the same Stripe-Account header.
// The ledger must still verify the obligation, deduplicate the payment and commit the posting transactionally.
export function reconciledSubscriptionInvoice(binding: unknown, provider: {
  account: string; invoice: unknown; paymentIntent: unknown; charge: unknown;
}) {
  const expected = invoiceBinding.safeParse(binding);
  const observed = confirmedInvoice.safeParse(provider.invoice);
  const intent = confirmedIntent.safeParse(provider.paymentIntent);
  const charge = confirmedCharge.safeParse(provider.charge);
  if (!expected.success || !observed.success || !intent.success || !charge.success) return null;
  const left = expected.data;
  const right = observed.data;
  const [line] = right.lines.data;
  const [payment] = right.payments.data;
  if (left.account !== provider.account || left.invoice !== right.id || left.invoice !== payment.invoice
    || left.customer !== right.customer || left.customer !== intent.data.customer || left.customer !== charge.data.customer
    || left.subscription !== right.parent.subscription_details.subscription
    || left.subscription !== line.parent.subscription_item_details.subscription || left.price !== line.pricing.price_details.price
    || left.periodStart >= left.periodEnd || left.periodStart !== line.period.start || left.periodEnd !== line.period.end
    || left.currency !== right.currency || left.currency !== line.currency || left.currency !== payment.currency
    || left.currency !== intent.data.currency || left.currency !== charge.data.currency
    || left.amount !== right.total || left.amount !== right.amount_paid
    || left.amount !== line.amount || left.amount !== payment.amount_paid || left.amount !== intent.data.amount_received
    || left.amount !== charge.data.amount_captured || payment.payment.payment_intent !== intent.data.id
    || charge.data.payment_intent !== intent.data.id || charge.data.id !== intent.data.latest_charge) return null;
  return { account: left.account, invoice: right.id, intent: intent.data.id, obligation: left.obligation,
    amount: left.amount, currency: left.currency };
}
