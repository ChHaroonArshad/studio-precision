import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { signSimulatorEvent, verifySafepayMerchantSignature, verifySimulatorEvent } from "../src/lib/payments/protocol.ts";

const secret = "public-test-fixture-secret-for-local-signing";
const timestamp = "1796212800";
const instant = Number(timestamp) * 1000;
const fixture = { merchant: "merchant-a", transaction: "transaction-a", event: "event-1", kind: "settled", amount: "175000", currency: "PKR" };
const encode = value => Buffer.from(JSON.stringify(value));
const evidence = (body = encode(fixture), time = timestamp) => ({ body, timestamp: time, signature: signSimulatorEvent(secret, time, body) });

test("simulator authenticates raw notification bytes and exact minor units", () => {
  assert.deepEqual(verifySimulatorEvent(secret, evidence(), instant), fixture);
  assert.equal(verifySimulatorEvent(secret, { ...evidence(), body: encode({ ...fixture, amount: "175001" }) }, instant), null);
  assert.equal(verifySimulatorEvent(secret, { ...evidence(), body: Buffer.from(" " + encode(fixture).toString()) }, instant), null);
  assert.equal(verifySimulatorEvent(secret, { ...evidence(), signature: null }, instant), null);
});

test("simulator rejects stale and future notifications even with a valid signature", () => {
  assert.equal(verifySimulatorEvent(secret, evidence(), instant + 301000), null);
  assert.equal(verifySimulatorEvent(secret, evidence(), instant - 301000), null);
  assert.equal(verifySimulatorEvent(secret, evidence(encode(fixture), "not-a-time"), instant), null);
});

test("simulator rejects malformed amount and unrecognized state or fields", () => {
  for (const override of [{ amount: 175000 }, { amount: "1.2" }, { amount: "0" }, { currency: "PKR " },
    { kind: "browser-success" }, { gym_id: "foreign-gym" }, { merchant: "../merchant" }]) {
    assert.equal(verifySimulatorEvent(secret, evidence(encode({ ...fixture, ...override })), instant), null);
  }
  assert.equal(verifySimulatorEvent(secret, evidence(Buffer.from("not-json")), instant), null);
});

test("Safepay merchant verifier uses its separate SHA-512 HMAC and exact request bytes", () => {
  const body = encode(fixture);
  const signature = createHmac("sha512", secret).update(body).digest("hex");
  assert.equal(verifySafepayMerchantSignature(secret, body, signature), true);
  assert.equal(verifySafepayMerchantSignature(secret, Buffer.concat([body, Buffer.from("\n")]), signature), false);
  assert.equal(verifySafepayMerchantSignature(secret, body, evidence(body).signature), false);
  assert.equal(verifySafepayMerchantSignature("", body, signature), false);
});
