import assert from "node:assert/strict";
import test from "node:test";

import { encodeCsvCell } from "../src/lib/reports/csv.ts";

test("CSV text stays literal across spreadsheet formula prefixes and Unicode normalization", () => {
  for (const input of ["=1", " +12", "-123", "@name", "\u200b=1", "\uff1d1", "\t=1", "\ufeff-1"]) {
    assert.ok(encodeCsvCell(input).startsWith(`"'`), JSON.stringify(input));
  }
  assert.equal(encodeCsvCell('Studio "Monthly", Premier'), '"Studio ""Monthly"", Premier"');
  assert.equal(encodeCsvCell("Studio\r\nMonthly"), '"Studio  Monthly"');
});

test("CSV exact financial values remain exact when they exceed spreadsheet precision", () => {
  assert.equal(encodeCsvCell(-150n), "-150");
  assert.equal(encodeCsvCell(999999999999999n), "999999999999999");
  assert.equal(encodeCsvCell(1000000000000000n), `"'1000000000000000"`);
  assert.equal(encodeCsvCell(-1000000000000000n), `"'-1000000000000000"`);
});
