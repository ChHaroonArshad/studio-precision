import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const authRoot = new URL("../src/lib/auth/", import.meta.url);
const authAction = new URL("../src/app/(auth)/profile/actions.ts", import.meta.url);
const providerReturn = new URL("../src/app/(auth)/auth/email-change/return/route.ts", import.meta.url);
const state = { user: null };
const authKey = Symbol.for("studio.test.account-email-change");
globalThis[authKey] = state;
const url = source => `data:text/javascript,${encodeURIComponent(source)}`;
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.startsWith(authRoot.href) || [authAction.href, providerReturn.href].includes(context.parentURL)) {
    if (specifier === "server-only") return { url: url("export {}"), shortCircuit: true };
    if (specifier === "next/cache") return { url: url("export function revalidatePath() {}"), shortCircuit: true };
    if (specifier === "@/lib/auth/require-user") return {
      url: url("export async function requireAuthenticatedUser() { return globalThis[Symbol.for('studio.test.account-email-change')].user }"), shortCircuit: true,
    };
    if (specifier === "@/lib/supabase/env") return {
      url: url("export function configuredOrigin(origin) { return new URL(origin).origin }"), shortCircuit: true,
    };
    if (specifier.startsWith("@/lib/auth/")) return next(new URL(specifier.slice(11) + ".ts", authRoot).href, context);
    if (specifier.startsWith("./") && !specifier.endsWith(".ts")) return next(specifier + ".ts", context);
  }
  return next(specifier, context);
} });

const { requestAccountEmailChange } = await import(authAction.href);
const { GET } = await import(providerReturn.href);
const { emailChangeHasRecentProof } = await import(new URL("email-change-policy.ts", authRoot).href);
hooks.deregister();

const actor = "50000000-0000-4000-8000-000000000001";
const oldEmail = "old@example.test";
const newEmail = "new@example.test";
const now = () => Math.floor(Date.now() / 1000);
const jwt = () => ({ sub: actor, role: "authenticated", aal: "aal1", is_anonymous: false,
  amr: [{ method: "password", timestamp: now() }] });

function fixture(t) {
  const saved = [process.env.STUDIO_ACCOUNT_EMAIL_CHANGE, process.env.APP_ORIGIN];
  process.env.STUDIO_ACCOUNT_EMAIL_CHANGE = "verified-dual-confirmation";
  process.env.APP_ORIGIN = "http://127.0.0.1:3100";
  t.after(() => {
    for (const [index, key] of ["STUDIO_ACCOUNT_EMAIL_CHANGE", "APP_ORIGIN"].entries()) {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    }
  });
  let claims = jwt();
  let nextLevel = "aal1";
  let result = { data: { user: { id: actor, email: oldEmail } }, error: null };
  const calls = [];
  state.user = { kind: "authenticated", id: actor, email: oldEmail, emailVerified: true, supabase: { auth: {
    getClaims: async () => ({ data: { claims }, error: null }),
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { nextLevel }, error: null }) },
    async updateUser(attributes, options) { calls.push({ attributes, options }); return result; },
  } } };
  return { calls, setClaims: value => { claims = value; }, requireMfa: () => { nextLevel = "aal2"; },
    reject: () => { result = { data: { user: null }, error: { message: "Sensitive provider-only details" } }; },
    immediate: () => { result = { data: { user: { id: actor, email: newEmail } }, error: null }; } };
}

async function submit(email = newEmail, extra) {
  const form = new FormData();
  form.append("email", email);
  if (extra) form.append(...extra);
  return requestAccountEmailChange({ status: "idle" }, form);
}

test("requires recent signed password proof or recent TOTP for an MFA account", () => {
  const instant = now();
  const claims = jwt();
  assert(emailChangeHasRecentProof(claims, actor, "aal1", instant));
  assert(!emailChangeHasRecentProof(claims, actor, "unrecognized-assurance", instant));
  assert(!emailChangeHasRecentProof(claims, actor, "aal2", instant));
  assert(!emailChangeHasRecentProof(claims, "different actor", "aal1", instant));
  assert(!emailChangeHasRecentProof({ ...claims, is_anonymous: true }, actor, "aal1", instant));
  assert(!emailChangeHasRecentProof({ ...claims, amr: [...claims.amr, "recovery"] }, actor, "aal1", instant));
  assert(!emailChangeHasRecentProof({ ...claims, amr: [{ method: "password", timestamp: instant - 601 }] }, actor, "aal1", instant));
  assert(!emailChangeHasRecentProof({ ...claims, amr: [{ method: "password", timestamp: instant + 31 }] }, actor, "aal1", instant));
  assert(!emailChangeHasRecentProof({ ...claims, aal: "aal2" }, actor, "aal2", instant));
  assert(emailChangeHasRecentProof({ ...claims, aal: "aal2", amr: [{ method: "totp", timestamp: instant - 600 }] }, actor, "aal2", instant));
});

test("requests a change for the signed-in identity using only the fixed return destination", async t => {
  const { calls } = fixture(t);
  const result = await submit();
  assert.equal(result.status, "success");
  assert.match(result.message, /both email addresses/);
  assert.deepEqual(calls, [{ attributes: { email: newEmail },
    options: { emailRedirectTo: "http://127.0.0.1:3100/auth/email-change/return" } }]);
  const returned = GET(new Request("http://127.0.0.1:3100/auth/email-change/return?code=fixture&next=https://example.test"));
  assert.equal(returned.status, 303);
  assert.equal(returned.headers.get("location"), "/profile");
  assert.equal(returned.headers.get("referrer-policy"), "no-referrer");
  assert.equal(returned.headers.get("set-cookie"), null);
});

test("rejects unsafe inputs, unavailable identity, and insufficient assurance before contacting the provider", async t => {
  const ctx = fixture(t);
  for (const input of ["", "bad@address", oldEmail.toUpperCase(), "abc\u200b@example.test"]) assert((await submit(input)).errors.email);
  assert.equal((await submit(newEmail, ["userId", actor])).status, "error");
  assert.equal((await submit(newEmail, ["email", "another@example.test"])).status, "error");
  ctx.requireMfa();
  assert.match((await submit()).message, /complete your enrolled MFA/);
  ctx.setClaims({ ...jwt(), aal: "aal2", sub: "another actor", amr: [{ method: "totp", timestamp: now() }] });
  assert.equal((await submit()).status, "error");
  state.user.emailVerified = false;
  assert.equal((await submit()).status, "error");
  assert.equal(ctx.calls.length, 0);
});

test("keeps provider failures private and leaves the workflow off until enabled", async t => {
  const ctx = fixture(t);
  ctx.reject();
  const result = await submit();
  assert.equal(result.status, "error");
  assert.doesNotMatch(result.message, /provider-only/);
  ctx.immediate();
  assert.equal((await submit()).status, "error");
  delete process.env.STUDIO_ACCOUNT_EMAIL_CHANGE;
  assert.equal((await submit()).status, "error");
  assert.equal(ctx.calls.length, 2);
  assert.equal(GET().status, 404);
});
