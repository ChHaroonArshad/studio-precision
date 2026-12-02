import assert from "node:assert/strict";
import test from "node:test";

import { configuredOrigin } from "../src/lib/supabase/env.ts";

test("runtime configuration accepts HTTPS and local production-mode previews", () => {
  assert.equal(configuredOrigin(" https://studio.example.test/ ", "APP_ORIGIN"), "https://studio.example.test");
  assert.equal(configuredOrigin("http://127.0.0.1:3059", "APP_ORIGIN"), "http://127.0.0.1:3059");
});

test("runtime configuration rejects foreign HTTP, credentials, paths, and malformed URLs without echoing them", () => {
  for (const value of [undefined, "malformed", "http://studio.example.test", "https://user:private@example.test",
    "http://localhost.example.test", "https://example.test/api", "https://example.test/?token=private", "https://example.test/#private"]) {
    assert.throws(() => configuredOrigin(value, "APP_ORIGIN"), error =>
      error.message === "APP_ORIGIN must be an HTTPS origin or a loopback HTTP origin.");
  }
});
