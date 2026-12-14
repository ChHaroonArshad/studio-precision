import assert from "node:assert/strict";
import { test } from "node:test";

import { recurringFixtureDatabase, runRecurringEvidenceBatch } from "../scripts/recurring-simulation-worker.mjs";

const fixture = {
  NODE_ENV: "development",
  STUDIO_PAYMENT_SIMULATOR: "1",
  STUDIO_RECURRING_FIXTURE_DATABASE_URL: "postgres://fixture@127.0.0.1:12345/postgres",
};

test("the recurring worker accepts explicit loopback development fixtures only", () => {
  assert.equal(recurringFixtureDatabase(fixture), fixture.STUDIO_RECURRING_FIXTURE_DATABASE_URL);
  assert.equal(recurringFixtureDatabase({ ...fixture, NODE_ENV: "production" }), null);
  assert.equal(recurringFixtureDatabase({ ...fixture, STUDIO_PAYMENT_SIMULATOR: "0" }), null);
  for (const url of ["postgres://fixture@192.0.2.1:12345/postgres", "postgres://fixture@127.0.0.1/postgres",
    "postgres://fixture@127.0.0.1:12345/postgres?host=example.test"]) {
    assert.equal(recurringFixtureDatabase({ ...fixture, STUDIO_RECURRING_FIXTURE_DATABASE_URL: url }), null);
  }
});

test("an unauthorized role cannot claim evidence", async () => {
  let queries = 0;
  const client = { async query() { queries++; return { rows: [{ allowed: false }] }; } };
  await assert.rejects(runRecurringEvidenceBatch(client, 1), /worker role is unavailable/);
  await assert.rejects(runRecurringEvidenceBatch(client, 26), /batch size/);
  assert.equal(queries, 1);
});

test("the batch forwards only the claimed identifiers, counts outcomes and stops at its limit", async () => {
  let claimed = 0;
  const client = { async query(sql, parameters) {
    if (sql.includes("pg_roles")) return { rows: [{ allowed: true }] };
    if (sql.includes("claim_synthetic_recurring_event")) {
      claimed++;
      return { rows: [{ claim: { event_id: `event-${claimed}`, lease_id: `lease-${claimed}` } }] };
    }
    assert.match(sql, /review_synthetic_recurring_event/);
    assert.deepEqual(parameters, [`event-${claimed}`, `lease-${claimed}`]);
    return { rows: [{ outcome: claimed === 1 ? "review" : "stale" }] };
  } };
  assert.deepEqual(await runRecurringEvidenceBatch(client, 2), { processed: 0, review: 1, stale: 1, retried: 0 });
  assert.equal(claimed, 2);
});

test("the batch retries transient conflicts and lets unexpected failures expire the lease", async () => {
  for (const code of ["40001", "40P01", "42501"]) {
    let retried = false;
    const client = { async query(sql, parameters) {
      if (sql.includes("pg_roles")) return { rows: [{ allowed: true }] };
      if (sql.includes("claim_")) return { rows: [{ claim: { event_id: "event", lease_id: "lease" } }] };
      assert.deepEqual(parameters, ["event", "lease"]);
      if (sql.includes("review_")) throw Object.assign(new Error("fixture conflict"), { code });
      assert.match(sql, /retry_synthetic_recurring_event/);
      retried = true;
      return { rows: [{ scheduled: true }] };
    } };
    if (code === "42501") await assert.rejects(runRecurringEvidenceBatch(client, 1), { code });
    else assert.equal((await runRecurringEvidenceBatch(client, 1)).retried, 1);
    assert.equal(retried, code !== "42501");
  }
});
