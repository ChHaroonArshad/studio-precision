import assert from "node:assert/strict";
import test from "node:test";
import { calendarDateInZone, isCalendarDate, membershipDaysRemaining, membershipEndDate, termStatus } from "../src/lib/memberships/dates.ts";

test("membership dates reject rollover, timestamps, zero years and invalid durations", () => {
  for (const value of ["2025-02-29", "2024-04-31", "2024-2-01", "0000-01-01", "2024-03-01T00:00:00Z"]) {
    assert.equal(isCalendarDate(value), false, value);
  }
  for (const months of [0, 1.5, 61]) assert.equal(membershipEndDate("2024-01-31", months), null);
  assert.equal(membershipEndDate("9999-12-01", 1), null);
  assert.equal(membershipEndDate("0099-12-31", 2), "0100-02-28");
});

test("calendar-month expiry clamps to month end and supports consecutive renewals", () => {
  assert.equal(membershipEndDate("2023-01-31", 1), "2023-02-28");
  const secondStart = membershipEndDate("2024-01-31", 1);
  assert.equal(secondStart, "2024-02-29");
  assert.equal(membershipEndDate(secondStart, 1), "2024-03-29");
  assert.equal(membershipEndDate("2024-02-29", 12), "2025-02-28");
  assert.equal(membershipEndDate("2024-12-31", 2), "2025-02-28");
});

test("the membership day follows the gym timezone across UTC midnight and DST", () => {
  const instant = new Date("2026-11-29T20:00:00.000Z");
  assert.equal(calendarDateInZone("Asia/Karachi", instant), "2026-11-30");
  assert.equal(calendarDateInZone("America/New_York", instant), "2026-11-29");
  assert.equal(calendarDateInZone("America/New_York", new Date("2025-03-09T07:01:00.000Z")), "2025-03-09");
});

test("member status uses inclusive starts and exclusive expiry across renewals and DST", () => {
  assert.equal(termStatus("2024-02-28", "2024-02-29", "2024-03-29"), "Upcoming");
  assert.equal(termStatus("2024-02-29", "2024-02-29", "2024-03-29"), "Active");
  assert.equal(termStatus("2024-03-29", "2024-02-29", "2024-03-29"), "Expired");
  assert.equal(termStatus("2024-03-29", "2024-03-29", "2024-04-29"), "Active");
  assert.equal(membershipDaysRemaining("2024-03-09", "2024-03-11"), 2);
  assert.equal(membershipDaysRemaining("2024-04-01", "2024-03-29"), 0);
  assert.equal(membershipDaysRemaining("2024-02-28", "2024-03-01"), 2);
});
