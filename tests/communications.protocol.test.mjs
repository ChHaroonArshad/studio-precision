import assert from "node:assert/strict";
import test from "node:test";
import {
  renderSimulationEmail, runCommunicationBatch, signSimulationCallback, simulatorDatabaseUrl, verifySimulationCallback,
} from "../scripts/lib/communication-simulator.mjs";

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

test("renders privacy-preserving email copy for the required event kinds", () => {
  for (const [kind, title] of [
    ["membership_expiring","Membership expiring soon"], ["payment_recorded","Payment recorded"],
    ["workout_assigned","Workout assigned"], ["class_rescheduled","Class rescheduled"],
    ["announcement_published","New gym announcement"],
  ]) {
    const email = renderSimulationEmail(kind);
    assert.equal(email.subject,"Studio Precision | "+title);
    assert.match(email.text,/Sign in to Studio Precision/);
    assert.doesNotMatch(email.text,/https?:\/\/|@|<\/?[a-z]/i);
  }
  for (const kind of ["missing_template","constructor",null]) assert.equal(renderSimulationEmail(kind),null);
});

test("the local worker records an unknown email template as failed without claiming delivery", async () => {
  let claimed = false;
  const results = [];
  const pool = {async query(sql, args) {
    if (sql.includes("from pg_roles")) return {rows:[{allowed:true}]};
    if (sql.includes("comm_plan_reminders")) return {rows:[{result:0}]};
    if (sql.includes("comm_claim")) {
      if (claimed) return {rows:[{job:null}]};
      claimed = true;
      return {rows:[{job:{id:payload.id,lease:payload.lease,state:"leased",kind:"unmapped_event",channel:"email",attempt:1,generation:0}}]};
    }
    if (sql.includes("comm_result")) {
      results.push(args);
      return {rows:[{ok:false}]};
    }
    assert.fail("Unexpected delivery callback");
  }};
  assert.deepEqual(await runCommunicationBatch(pool,{secret}),{planned:0,attempts:1,accepted:0,confirmations:0,replaysIgnored:0});
  assert.deepEqual(results,[[payload.id,payload.lease,"invalid_template"]]);
});

test("the synthetic worker executes an expiry reminder and ignores a replayed acknowledgement", async () => {
  const operations = [];
  const pool = {async query(sql, args) {
    if (sql.includes("from pg_roles")) return {rows:[{allowed:true}]};
    if (sql.includes("comm_plan_reminders")) return {rows:[{result:1}]};
    if (sql.includes("comm_claim")) return {rows:[{job:{state:"leased",id:payload.id,lease:payload.lease,
      channel:"email",kind:"membership_expired",attempt:1,generation:0}}]};
    if (sql.includes("comm_result")) {
      operations.push(["accepted", ...args]);
      return {rows:[{ok:true}]};
    }
    if (sql.includes("comm_callback")) {
      operations.push(["callback", ...args]);
      return {rows:[{ok:operations.length === 2}]};
    }
    assert.fail("Unexpected synthetic operation");
  }};
  assert.deepEqual(await runCommunicationBatch(pool,{secret,limit:1,scenarios:{email:"callback_replay"}}),
    {planned:1,attempts:1,accepted:1,confirmations:1,replaysIgnored:1});
  assert.deepEqual(operations,[["accepted",payload.id,payload.lease,"accepted"],
    ["callback",payload.id,payload.lease,payload.lease,true],["callback",payload.id,payload.lease,payload.lease,true]]);
});
