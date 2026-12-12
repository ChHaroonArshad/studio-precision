import assert from "node:assert/strict";
import test from "node:test";
import { privateContactSearch, publicMemberSearch } from "../src/lib/members/search-privacy.ts";

test("route-safe search excludes emails and telephone fragments",()=>{
  for (const value of ["qa@example.test","+44 (20) 7946-0123","7946-0123","79460123","123"]) {
    assert.equal(publicMemberSearch(value),"");
  }
  assert.equal(publicMemberSearch("Member Lastname"),"Member Lastname");
  assert.equal(publicMemberSearch("QA-123"),"QA-123");
});

test("private lookup accepts only bounded email or phone-shaped values",()=>{
  assert.equal(privateContactSearch(" qa@example.test "),"qa@example.test");
  assert.equal(privateContactSearch("+44 (20) 7946-0123",true),"442079460123");
  assert.equal(privateContactSearch("qa@example.test",true),null);
  for (const value of ["001\n123","1234567890123456","a".repeat(201),"@(1,2) 3",null,new Blob(["15555550123"])]) {
    assert.equal(privateContactSearch(value),null);
  }
});
