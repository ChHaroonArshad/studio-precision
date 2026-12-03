import assert from "node:assert/strict";
import test from "node:test";
import { signSimulationCallback, simulatorDatabaseUrl, verifySimulationCallback } from "../scripts/lib/communication-simulator.mjs";

const clock = 1796256000000;
const timestamp = String(clock / 1000);
const payload = {
  id: "bdc8a0eb-51f4-49e0-9e89-23bd1787fd47",
  lease: "6c4facc3-e26d-418d-a103-31df979a1ab8",
  event: "737b98d4-2adf-49eb-bcf4-b3f3e1191c39",
  delivered: true,
};
const secret = Buffer.alloc(32, 56);

test("simulator callback authenticates its full raw payload and enforces a freshness limit", () => {
  const callback = signSimulationCallback(secret, timestamp, payload);
  assert.deepEqual(verifySimulationCallback(secret, callback, clock), payload);
  assert.equal(verifySimulationCallback(secret, callback, clock + 301000), null);
  assert.equal(verifySimulationCallback(secret, callback, clock - 301000), null);
  assert.equal(verifySimulationCallback(Buffer.alloc(32, 99), callback, clock), null);
  assert.equal(verifySimulationCallback(secret, { ...callback, raw: Buffer.from(JSON.stringify({ ...payload, delivered: false })) }, clock), null);
  assert.equal(verifySimulationCallback(secret, { ...callback, signature: "bad" }, clock), null);
});

test("simulator rejects additional callback fields and requires explicit local development configuration", () => {
  const callback = signSimulationCallback(secret, timestamp, { ...payload, destination: "https://example.test" });
  assert.equal(verifySimulationCallback(secret, callback, clock), null);
  const env = { NODE_ENV: "development", STUDIO_COMMUNICATION_SIMULATOR: "1",
    STUDIO_COMMUNICATION_DATABASE_URL: "postgresql://worker@127.0.0.1:5432/local" };
  assert.equal(simulatorDatabaseUrl(env), env.STUDIO_COMMUNICATION_DATABASE_URL);
  assert.equal(simulatorDatabaseUrl({ ...env, NODE_ENV: "production" }), null);
  assert.equal(simulatorDatabaseUrl({ ...env, STUDIO_COMMUNICATION_SIMULATOR: "0" }), null);
  assert.equal(simulatorDatabaseUrl({ ...env, STUDIO_COMMUNICATION_DATABASE_URL: "postgresql://worker@example.test:5432/local" }), null);
});
