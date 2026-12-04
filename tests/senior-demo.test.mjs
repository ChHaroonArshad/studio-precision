import assert from "node:assert/strict";
import test from "node:test";
import { demoLedgerMoney, loopbackEnvironment } from "./auth.integration.test.mjs";

test("the senior demo reconciles rows by recording date and preserves prior-period balances", () => {
  const ledger = {
    term: { currency: "USD", currency_minor_digits: 2, price_minor: "4900", starts_on: "2026-12-01" },
    recognized: true,
    entries: [
      { amount_minor: "1200", method: "cash", recorded_on: "2026-12-02" },
      { amount_minor: "1200", method: "cash", recorded_on: "2026-12-03", reversal_of: "synthetic-receipt" },
      { amount_minor: "1800", method: "bank_transfer", recorded_on: "2026-12-03" },
    ],
  };
  assert.deepEqual(demoLedgerMoney(ledger, "2026-12-01", "2026-12-03"), [{
    currency: "USD", digits: 2, gross: "3000", reversed: "1200", net: "1800", cash: "1200", bank: "1800",
    reversal_count: 1, terms: 1, billed: "4900", outstanding: "3100", partial: 1, settled: 0,
  }]);
  const [beforeReversal] = demoLedgerMoney(ledger, "2026-12-01", "2026-12-02");
  assert.equal(beforeReversal.outstanding, "3700");
  assert.equal(beforeReversal.reversed, "0");
  const [laterPeriod] = demoLedgerMoney(ledger, "2026-12-03", "2026-12-03");
  assert.equal(laterPeriod.net, "600");
  assert.equal(laterPeriod.outstanding, "3100");
});

test("local fixture subprocesses discard inherited external integration settings", t => {
  const names = ["STUDIO_EXERCISE_MEDIA", "STUDIO_PAYMENT_SIMULATOR", "STUDIO_PAYMENT_INGEST_DATABASE_URL",
    "SUPABASE_ACCESS_TOKEN", "NEXT_PUBLIC_SUPABASE_URL", "APP_ORIGIN", "PGHOST"];
  const before = names.map(name => [name, process.env[name]]);
  t.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  for (const name of names) process.env[name] = "local-test-placeholder";
  const env = loopbackEnvironment();
  for (const name of names) assert.equal(Object.hasOwn(env, name), false, name);
});
