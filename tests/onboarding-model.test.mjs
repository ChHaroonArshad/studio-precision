import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const source = new URL("../src/", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(new URL(specifier.slice(2) + ".ts", source).href, context);
    if (specifier.startsWith(".") && context.parentURL?.startsWith(source) && !/\.[a-z0-9]+$/i.test(specifier)) {
      return next(new URL(specifier + ".ts", context.parentURL).href, context);
    }
    return next(specifier, context);
  },
});
const { invitedSignup, ownerSignup, submittedOnboardingFields, tenantInvitation } = await import("../src/lib/auth/onboarding-model.ts");

test("owner signup normalizes synthetic emails and rejects client-supplied roles", () => {
  const draft = { owner: "Owner", displayName: "Studio", slug: "studio-local", timezone: "UTC", currency: "USD",
    confirm: "yes", email: " OWNER@EXAMPLE.TEST ", password: "synthetic-only" };
  assert.equal(ownerSignup.parse(draft).email, "owner@example.test");
  assert.equal(ownerSignup.safeParse({ ...draft, role: "super_admin" }).success, false);
  assert.equal(ownerSignup.safeParse({ ...draft, email: "owner@example.org" }).success, false);
  assert.equal(ownerSignup.safeParse({ ...draft, confirm: "" }).success, false);
});

test("invitation fields accept tenant roles only and prevent duplicate or added values", () => {
  const form = new FormData();
  form.set("$ACTION_ID_test", "");
  form.set("email", "member@example.test");
  form.set("role", "member");
  const member = "67900000-0000-4000-8000-000000000021";
  form.set("member", member);
  const names = ["email", "role", "member"];
  assert.deepEqual(tenantInvitation.parse(submittedOnboardingFields(form, names)), { email: "member@example.test", role: "member", member });
  assert.equal(tenantInvitation.safeParse({ email: "member@example.test", role: "trainer", member }).success, false);
  assert.equal(tenantInvitation.safeParse({ email: "member@example.test", role: "gym_admin", member: "" }).success, false);
  form.append("role", "trainer");
  assert.equal(submittedOnboardingFields(form, names), null);
});

test("invited signup requires the original proof and accepts only synthetic email and ordinary user input", () => {
  const input = { token: "a".repeat(64), name: " Test Invitee ", email: " Invited@Example.Test ", password: "synthetic-only" };
  assert.deepEqual(invitedSignup.parse(input), { ...input, name: "Test Invitee", email: "invited@example.test" });
  for (const attack of [{ token: "unused" }, { email: "real@example.org" }, { role: "gym_admin" },
    { gymId: "69810000-0000-4000-8000-000000000011" }, { next: "https://example.test" }]) {
    assert.equal(invitedSignup.safeParse({ ...input, ...attack }).success, false);
  }
});
