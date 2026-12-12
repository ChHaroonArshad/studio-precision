import assert from "node:assert/strict";
import test from "node:test";

import { termLifecycleActions, termStatus } from "../src/lib/memberships/dates.ts";

test("membership dates retain their boundaries independently of immediate access changes",()=>{
  assert.equal(termStatus("2026-12-01","2026-12-02","2027-01-02"),"Upcoming");
  assert.equal(termStatus("2026-12-02","2026-12-02","2027-01-02","suspended"),"Suspended");
  assert.equal(termStatus("2027-01-02","2026-12-02","2027-01-02","suspended"),"Expired");
  assert.equal(termStatus("2027-01-02","2026-12-02","2027-01-02","cancelled"),"Cancelled");
  assert.equal(termStatus("2026-12-02","2026-12-02","2027-01-02"),"Active");
});

test("only the applicable immediate lifecycle actions appear for each status",()=>{
  assert.deepEqual(termLifecycleActions("Active"),["suspend","cancel"]);
  assert.deepEqual(termLifecycleActions("Suspended"),["resume","cancel"]);
  assert.deepEqual(termLifecycleActions("Upcoming"),["cancel"]);
  assert.deepEqual(termLifecycleActions("Expired"),[]);
  assert.deepEqual(termLifecycleActions("Cancelled"),[]);
});
