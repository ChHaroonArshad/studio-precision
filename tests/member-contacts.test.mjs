import assert from "node:assert/strict";
import test from "node:test";
import { contactPhoneFragment, memberContactSchema, readMemberContacts } from "../src/lib/members/contacts.ts";

test("normalizes operational contacts without assuming a local country code", () => {
  assert.deepEqual(memberContactSchema.parse({ contactEmail: " QA@Example.test ", contactPhone: " +44 (20) 7946-0958 " }),
    { contactEmail: "qa@example.test", contactPhone: "+442079460958" });
  assert.equal(memberContactSchema.parse({ contactEmail: "", contactPhone: "020 7946 0958" }).contactPhone, "02079460958");
  assert.deepEqual(memberContactSchema.parse({ contactEmail: " ", contactPhone: " " }), { contactEmail: "", contactPhone: "" });
});

test("invalid, ambiguous or forged input does not become a contact", () => {
  for (const phone of ["+12", "()", "++4412345678", "1234567 ext. 3", "1234567890123456"]) {
    assert.equal(memberContactSchema.safeParse({ contactEmail: "", contactPhone: phone }).success, false);
  }
  assert.equal(memberContactSchema.safeParse({ contactEmail: "test@example", contactPhone: "" }).success, false);
  const data = new FormData();
  assert.deepEqual(readMemberContacts(data, true), { contactEmail: "", contactPhone: "" });
  data.append("contactEmail", "first@example.test");
  data.append("contactEmail", "second@example.test");
  data.append("contactPhone", new Blob(["1234567"]));
  assert.equal(memberContactSchema.safeParse(readMemberContacts(data, true)).success, false);
});

test("phone search emits only digits for the database filter", () => {
  assert.equal(contactPhoneFragment("(20) 7946"), "207946");
  assert.equal(contactPhoneFragment("+44-20"), "4420");
  for (const search of ["20", "QA-0020", "555),status.eq.active", "1234567890123456"]) {
    assert.equal(contactPhoneFragment(search), undefined);
  }
});
