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
const { buildFrequencyCsv, buildReportCsv, encodeCsvCell } = await import("../src/lib/reports/csv.ts");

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

test("attendance totals leave duration unknown when no visit was completed", () => {
  const text = buildFrequencyCsv([{ full_name:"Fixture",member_number:"A-10",visits:2 }],{
    visits:2,completed:0,open:1,known_durations:0,unknown_durations:2,known_minutes:null,average_minutes:null,
  });
  assert.match(text, /"Fixture","A-10",2/);
  assert.match(text, /"Unknown durations","",2/);
  assert.match(text, /"Total known minutes","","Unknown"/);
  assert.match(text, /"Average known minutes","","Unknown"/);
});

test("monthly attrition export keeps the opening cohort, separate exit counts and a blank zero-denominator rate", () => {
  const csv = buildReportCsv({
    from:"2024-02-01", to:"2024-03-31", membership:{}, attendance:0, plans:[], trend:[], money:[],
    plan:"scope",
    attrition:[
      {month:"2024-02-01",through:"2024-02-29",opening:6,retained:2,suspended:1,cancelled:1,expired:1,archived:1,attrition_percent:66.67},
      {month:"2024-03-01",through:"2024-03-31",opening:0,retained:0,suspended:0,cancelled:0,expired:0,archived:0,attrition_percent:null},
    ],
  });
  assert.match(csv, /"suspended","2024-02-01","2024-02-29","","",1/);
  assert.match(csv, /"attrition_percent","2024-02-01","2024-02-29","","",66\.67/);
  assert.match(csv, /"attrition_percent","2024-03-01","2024-03-31","","",""/);
});
