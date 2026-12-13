import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { reconciledSubscriptionInvoice, stripeApiVersion, subscriptionCancellation, subscriptionCheckout,
  subscriptionPaymentMethodPortal, verifySubscriptionEvent } from "../src/lib/payments/stripe-subscription-protocol.ts";
import { stripeInvoiceFixture } from "./fixtures/stripe-invoice.mjs";
import { createSubscriptionSimulation, enqueueSubscriptionEvidence } from "../scripts/stripe-subscription-simulator.mjs";

const now = 1796280000;
const account = "acct_FixtureA";
const otherAccount = "acct_FixtureB";
const secret = "whsec_" + "x".repeat(32);
const rotated = "whsec_" + "y".repeat(32);
const endpoint = { expectedAccount: account, secrets: [rotated, secret] };
const uuid = index => `74b981d7-cd08-403d-a92d-${String(index).padStart(12,"0")}`;

function event(fields = {}) {
  return Buffer.from(JSON.stringify({ object: "event", id: "evt_TestFixture", type: "invoice.paid", account,
    api_version: stripeApiVersion, created: now - 900, livemode: false,
    data: { object: { id: "in_InvoiceFixture" } }, ...fields }, null, 2));
}

function signature(body, time = now, key = secret) {
  return `t=${time},v1=${createHmac("sha256",key).update(`${time}.`).update(body).digest("hex")}`;
}

test("bridges only verified invoice metadata and a content hash to the durable inbox", async () => {
  const scope={gym:uuid(1),member:uuid(2),period:uuid(3)};
  const body=event();
  const calls=[];
  const client={async query(sql,params) { calls.push({sql,params}); return {rows:[{outcome:"queued"}]}; }};
  assert.equal(await enqueueSubscriptionEvidence(client,scope,endpoint,body,signature(body,now,rotated),now),"queued");
  assert.equal(await enqueueSubscriptionEvidence(client,scope,endpoint,body,signature(body,now-301),now),"rejected");
  const unrelated=event({type:"checkout.session.completed",data:{object:{id:"cs_test_DemoSession"}}});
  assert.equal(await enqueueSubscriptionEvidence(client,scope,endpoint,unrelated,signature(unrelated),now),"observed");
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].params,[scope.gym,scope.member,scope.period,"in_InvoiceFixture","evt_TestFixture","invoice.paid",
    createHash("sha256").update(body).digest("hex")]);
});

test("authenticates exact webhook bytes and supports endpoint secret rotation", () => {
  const body = event();
  const header = signature(body);
  assert.equal(verifySubscriptionEvent(body, header, endpoint, now)?.id,"evt_TestFixture");
  assert.equal(verifySubscriptionEvent(body, header + "," + signature(body,now,rotated).split(",")[1], endpoint, now)?.account,account);
  assert.equal(verifySubscriptionEvent(body, header + ",v0=legacy", endpoint, now)?.type,"invoice.paid");
  assert.equal(verifySubscriptionEvent(Buffer.from(JSON.stringify(JSON.parse(body))),header,endpoint,now),null);
  assert.equal(verifySubscriptionEvent(body,header.replace("v1=","v0="),endpoint,now),null);
  assert.equal(verifySubscriptionEvent(body,header + `,t=${now}`,endpoint,now),null);
  assert.equal(verifySubscriptionEvent(body,signature(body,now-301),endpoint,now),null);
  assert.equal(verifySubscriptionEvent(body,signature(body,now+301),endpoint,now),null);
  assert.equal(verifySubscriptionEvent(body,header,{...endpoint,secrets:[]},now),null);
});

test("rejects another account, live events, unsupported schema, and unrelated object types", () => {
  for (const fields of [{ account: otherAccount }, { livemode: true }, { api_version: "2024-01-01" },
    { account: undefined }, { type: "payment_intent.succeeded" }, { data: { object: { id: "sub_FixtureSub" } } },
    { created: now + 301 }]) {
    const body = event(fields);
    assert.equal(verifySubscriptionEvent(body,signature(body),endpoint,now),null,JSON.stringify(fields));
  }
  const session = event({ type: "checkout.session.completed", data: { object: { id: "cs_test_SessionFixture" } } });
  assert.equal(verifySubscriptionEvent(session,signature(session),endpoint,now)?.type,"checkout.session.completed");
});

test("builds a stable direct-account Checkout request using only approved sandbox membership consent", () => {
  const consent = { gym: uuid(1), member: uuid(2), consent: uuid(3), request: uuid(4), domain: "gym_membership",
    approved: true, mode: "sandbox", account, customer: "cus_FixtureMember", price: "price_FixturePlan",
    currency: "PKR", amount: "200000", durationMonths: 1, currencyMinorDigits: 2 };
  const price = { object: "price", id: consent.price, livemode: false, active: true, currency: "pkr", unit_amount: 200000,
    type: "recurring", billing_scheme: "per_unit", custom_unit_amount: null, transform_quantity: null,
    recurring: { interval: "month", interval_count: 1, usage_type: "licensed", trial_period_days: null } };
  const origin = "https://studio.example.test";
  const request = subscriptionCheckout(consent,origin,{account,price});
  assert.equal(request.url,"https://api.stripe.com/v1/checkout/sessions");
  assert.equal(request.headers["Stripe-Account"],account);
  assert.equal(request.headers["Stripe-Version"],stripeApiVersion);
  assert.equal(request.headers["Idempotency-Key"],subscriptionCheckout(consent,origin,{account,price}).headers["Idempotency-Key"]);
  assert.equal(request.body.get("mode"),"subscription");
  assert.equal(request.body.get("line_items[0][quantity]"),"1");
  assert.equal(request.body.get("currency"),"pkr");
  assert.equal(request.body.get("adaptive_pricing[enabled]"),"false");
  assert.equal(request.body.get("client_reference_id"),uuid(3));
  assert.equal(request.body.get("success_url"),`https://studio.example.test/gyms/${uuid(1)}/member/billing/online?subscription=awaiting-confirmation`);
  assert.doesNotMatch(request.body.toString(),new RegExp(uuid(2)));
  for (const fields of [{ approved: false }, { domain: "platform_saas" }, { mode: "live" }, { amount: 0 },
    { customer: "foo" }, { currencyMinorDigits: 0 }]) {
    assert.throws(() => subscriptionCheckout({...consent,...fields},origin,{account,price}));
  }
  for (const invalidOrigin of ["http://studio.example.test", "https://user@studio.example.test", "https://studio.example.test/redirect"]) {
    assert.throws(() => subscriptionCheckout(consent,invalidOrigin,{account,price}));
  }
  assert.throws(() => subscriptionCheckout(consent,origin,{account:otherAccount,price}));
  for (const fields of [{ currency: "usd" }, { unit_amount: 200001 }, { active: false }, { livemode: true },
    { recurring: {...price.recurring,interval_count: 2} }, { recurring: {...price.recurring,trial_period_days: 5} }]) {
    assert.throws(() => subscriptionCheckout(consent,origin,{account,price:{...price,...fields}}));
  }
});

test("limits cancellation to period-end and limits the billing portal to payment method recovery", () => {
  const approved = { domain: "gym_membership", mode: "sandbox", approved: true, account, customer: "cus_FixtureMember",
    subscription: "sub_FixtureSub", request: uuid(6) };
  const cancellation = subscriptionCancellation({ ...approved, cancellation: "period_end" });
  assert.equal(cancellation.url,"https://api.stripe.com/v1/subscriptions/sub_FixtureSub");
  assert.equal(cancellation.headers["Stripe-Account"],account);
  assert.equal(cancellation.body.get("cancel_at_period_end"),"true");
  assert.equal(cancellation.body.get("proration_behavior"),"none");
  assert.throws(() => subscriptionCancellation({ ...approved, cancellation: "immediate" }));
  assert.throws(() => subscriptionCancellation({ ...approved, cancellation: "period_end", mode: "live" }));
  const recovery = subscriptionPaymentMethodPortal({ ...approved, gym: uuid(1), configuration: "bpc_Fixture" },"https://studio.example.test");
  assert.equal(recovery.url,"https://api.stripe.com/v1/billing_portal/sessions");
  assert.equal(recovery.body.get("flow_data[type]"),"payment_method_update");
  assert.equal(recovery.body.get("customer"),"cus_FixtureMember");
  assert.equal(new URL(recovery.body.get("return_url")).origin,"https://studio.example.test");
  assert.throws(() => subscriptionPaymentMethodPortal({ ...approved, gym: uuid(1), configuration: "bpc_Fixture",
    flow: "subscription_update" },"https://studio.example.test"));
});

const binding = { account, customer: "cus_FixtureMember", subscription: "sub_FixtureSub", price: "price_FixturePlan",
  invoice: "in_InvoiceFixture", periodStart: now, periodEnd: now + 86400 * 31, currency: "PKR", amount: "200000",
  obligation: uuid(5), domain: "gym_membership", currencyMinorDigits: 2 };

test("rehearses two explicitly approved periods through failed payment, retry and reordered delivery", () => {
  const renewal = { ...binding, invoice: "in_SecondFixture", obligation: uuid(15),
    periodStart: binding.periodEnd, periodEnd: binding.periodEnd + 86400 * 30 };
  const lab = createSubscriptionSimulation({account,secrets:[secret],approvedCycles:[binding,renewal]});
  const deliver = (fields, evidence) => {
    const bytes = event(fields);
    return lab.receive(bytes,signature(bytes),now,evidence);
  };
  const nextEvidence = stripeInvoiceFixture(renewal);
  const nextEvent = { id:"evt_RenewalFixture", data:{object:{id:renewal.invoice}} };
  assert.equal(deliver(nextEvent,nextEvidence).outcome,"reconciled");
  const first = stripeInvoiceFixture(binding);
  assert.equal(deliver({id:"evt_FailedFixture",type:"invoice.payment_failed"},first).outcome,"observed");
  assert.equal(deliver({},null).outcome,"awaiting_evidence");
  assert.equal(deliver({},first).outcome,"payment_conflict");
  first.paymentIntent.id = first.charge.payment_intent = first.invoice.payments.data[0].payment.payment_intent = "pi_FirstFixture";
  assert.equal(deliver({},first).outcome,"reconciled");
  assert.equal(deliver({id:"evt_LateFailure",type:"invoice.payment_failed"}).outcome,"already_reconciled");
  assert.equal(deliver({id:"evt_DuplicateInvoice"},first).outcome,"already_reconciled");
  assert.equal(deliver(nextEvent,nextEvidence).outcome,"already_reconciled");
  assert.equal(deliver({...nextEvent,type:"invoice.voided"}).outcome,"event_conflict");
  assert.equal(deliver({id:"evt_OtherAccount",account:otherAccount},first).outcome,"rejected");
  assert.equal(deliver({id:"evt_OutsideScope",data:{object:{id:"in_UnboundFixture"}}},first).outcome,"observed");
  const snapshot = lab.snapshot();
  assert.deepEqual(snapshot.postings.map(item=>item.obligation),[renewal.obligation,binding.obligation]);
  snapshot.postings[0].amount = "1";
  assert.equal(lab.snapshot().postings[0].amount,"200000");
  assert.throws(()=>createSubscriptionSimulation({account,secrets:[secret],approvedCycles:[binding,{...renewal,obligation:binding.obligation}]}));
});

const stripeReads = () => stripeInvoiceFixture(binding);

test("matches only a single fully paid recurring invoice to the existing gym obligation", () => {
  assert.deepEqual(reconciledSubscriptionInvoice(binding,stripeReads()),{ account, invoice: binding.invoice,
    intent: "pi_PaymentFixture", obligation: binding.obligation, amount: "200000", currency: "PKR" });
  for (const fields of [{ currency: "USD" }, { amount: "200001" }, { amount: "200000.00" }, { price: "price_OtherPlan" },
    { customer: "cus_OtherMember" }, { subscription: "sub_OtherSubscription" }, { invoice: "in_OtherInvoice" },
    { periodEnd: now }, { periodEnd: now + 86400 }, { domain: "platform_saas" }]) {
    assert.equal(reconciledSubscriptionInvoice({...binding,...fields},stripeReads()),null,JSON.stringify(fields));
  }
  assert.equal(reconciledSubscriptionInvoice(binding,{...stripeReads(),account:otherAccount}),null);
});

test("preserves zero-decimal amounts and holds unsupported currency representations", () => {
  for (const currency of ["USD","EUR","GBP"]) {
    const terms = {...binding,currency};
    assert.equal(reconciledSubscriptionInvoice(terms,stripeInvoiceFixture(terms))?.currency,currency);
  }
  const yen = {...binding,currency:"JPY",amount:"2000",currencyMinorDigits:0};
  assert.equal(reconciledSubscriptionInvoice(yen,stripeInvoiceFixture(yen))?.amount,"2000");
  assert.equal(reconciledSubscriptionInvoice({...yen,currencyMinorDigits:2},stripeInvoiceFixture(yen)),null);
  const krona = {...yen,currency:"ISK"};
  assert.equal(reconciledSubscriptionInvoice(krona,stripeInvoiceFixture(krona)),null);
});

test("holds refunds, unpaid retries, incomplete pagination, and unsupported invoice adjustments for review", () => {
  const checks = [
    docs => { docs.invoice.amount_paid_off_stripe = 200000; },
    docs => { delete docs.invoice.amount_paid_off_stripe; },
    docs => { docs.invoice.post_payment_credit_notes_amount = 1; },
    docs => { docs.invoice.billing_reason = "subscription_update"; },
    docs => { docs.invoice.lines.has_more = true; },
    docs => { docs.invoice.lines.data[0].parent.subscription_item_details.proration = true; },
    docs => { docs.invoice.payments.data.push(docs.invoice.payments.data[0]); },
    docs => { docs.invoice.payments.data[0].payment.type = "payment_record"; },
    docs => { docs.paymentIntent.status = "requires_payment_method"; },
    docs => { docs.paymentIntent.livemode = true; },
    docs => { docs.paymentIntent.amount_received = 199999; },
    docs => { docs.charge.disputed = true; },
    docs => { docs.charge.amount_refunded = 1; },
    docs => { docs.charge.captured = false; },
    docs => { docs.charge.id = "ch_OtherCharge"; },
    docs => { docs.charge.transfer_data = { destination: otherAccount }; },
  ];
  for (const modify of checks) {
    const docs = stripeReads();
    modify(docs);
    assert.equal(reconciledSubscriptionInvoice(binding,docs),null,modify.toString());
  }
});
