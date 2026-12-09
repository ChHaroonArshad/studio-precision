import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const sourceRoot=new URL("../src/",import.meta.url).href;
registerHooks({
  resolve(specifier,context,next) {
    if (specifier.startsWith("@/")) {
      return next(new URL("../src/"+specifier.slice(2)+".ts",import.meta.url).href,context);
    }
    if (specifier.startsWith(".")&&context.parentURL?.startsWith(sourceRoot)&&!/\.[a-z0-9]+$/i.test(specifier)) {
      return next(new URL(specifier+".ts",context.parentURL).href,context);
    }
    return next(specifier,context);
  },
});

const { parseLedgerFilters,ledgerEntryLabel }=await import("../src/lib/billing/model.ts");
const { buildReportCsv,buildFrequencyCsv }=await import("../src/lib/reports/csv.ts");
const { parseReportSelection,attendanceFrequencyPage }=await import("../src/lib/reports/model.ts");
const { parsePlatformDirectory }=await import("../src/lib/platform/model.ts");
const { scheduleInput,templateInput,workoutBatchMembers }=await import("../src/lib/workouts/model.ts");

const plan="5a9c96c7-c804-4db0-b909-911127a25f85";
const member="9d857d05-3155-40d9-8284-19f56c3a939e";
const from="2026-11-01", to="2026-11-30";

test("payment filters validate exact values and preserve reversal semantics",()=>{
  assert.deepEqual(parseLedgerFilters({method:"cash",status:"reversed",sort:"oldest"}),
    {method:"cash",status:"reversed",sort:"oldest"});
  assert.equal(parseLedgerFilters({method:["cash","bank_transfer"]}),null);
  assert.equal(parseLedgerFilters({status:"refunded"}),null);
  assert.equal(ledgerEntryLabel({status:"reversed",reversal_of:null}),"Reversed payment");
  assert.equal(ledgerEntryLabel({method:"online",reversal_of:member}),"Refund");
});

test("report filters reject invalid plan and date input and bound attendance pages",()=>{
  assert.deepEqual(parseReportSelection(from,to,plan.toUpperCase()),{from,to,plan});
  assert.equal(parseReportSelection(from,to,[plan]),null);
  assert.equal(parseReportSelection("2026-02-29",to,plan),null);
  assert.equal(parseReportSelection(to,from,plan),null);
  assert.equal(parseReportSelection("2020-01-01",to,null),null);
  assert.equal(attendanceFrequencyPage(["2"]),1);
  assert.equal(attendanceFrequencyPage("99999"),10_000);
});

test("monthly and method totals share the selected plan and period in CSV",()=>{
  const report={
    from,to,plan,plan_options:[{id:plan,name:"Studio plan"}],registrations:null,sold:1,
    membership:{active:1,expired:0,upcoming:0,renewals:0},attendance:2,
    plans:[{plan_name:"Studio plan",members:1}],
    trend:[{day:from,through:to,attendance:2,completions:3}],
    money:[{currency:"USD",digits:2,gross:"500",reversed:"300",net:"200",cash:"300",bank:"200",
      billed:"1000",outstanding:"800",terms:1,partial:1,settled:0,reversal_count:1}],
    methods:[{method:"cash",currency:"USD",digits:2,gross:"300",reversed:"300",net:"0"},
      {method:"bank_transfer",currency:"USD",digits:2,gross:"200",reversed:"0",net:"200"}],
    monthly:[{month:from,currency:"USD",digits:2,net:"200"}],
  };
  const csv=buildReportCsv(report);
  assert.match(csv,/"Scope","Plan","2026-11-01","2026-11-30","","","Studio plan"/);
  assert.match(csv,/"billed_through_date".*1000/);
  assert.match(csv,/"outstanding_through_date".*800/);
  assert.match(csv,/"bank_transfer_net".*200/);
  assert.match(csv,/"cash_net".*0/);
  assert.match(csv,/"Monthly collections \(minor units\)","net".*200/);
  assert.doesNotMatch(csv,/Workout trend|Member registrations|Classes/);
  assert.match(buildFrequencyCsv([{full_name:"=1",member_number:"QA-1",visits:2}]),/"'=1","QA-1",2/);
});

test("workout form validates the date range, metadata and unique batch recipients",()=>{
  const date={template:plan+":1",date:from,through:to};
  assert.equal(scheduleInput.safeParse(date).success,true);
  assert.equal(scheduleInput.safeParse({...date,date:to,through:from}).success,false);
  assert.equal(workoutBatchMembers.safeParse([member,member.toUpperCase()]).success,false);
  assert.equal(workoutBatchMembers.safeParse([member,"someone else"]).success,false);
  assert.equal(workoutBatchMembers.safeParse([member,plan]).success,true);
  const values={name:"Controlled day",notes:"",goal:"Build strength",weeks:"6",schedule:"Thursday",
    items:JSON.stringify([{exercise_id:plan,sets:"2",target:"10",weight_kg:"",rest_seconds:"30",notes:""}])};
  assert.equal(templateInput.parse(values).weeks,6);
  assert.equal(templateInput.parse({...values,weeks:""}).weeks,0);
  assert.equal(templateInput.safeParse({...values,weeks:"105"}).success,false);
});

test("platform directory validates UTC date inputs, status and sorting",()=>{
  assert.deepEqual(parsePlatformDirectory({from,to,status:"suspended",sort:"newest"}),{from,to,status:"suspended",sort:"newest"});
  assert.equal(parsePlatformDirectory({from:to,to:from}),null);
  assert.equal(parsePlatformDirectory({sort:["name","oldest"]}),null);
  assert.equal(parsePlatformDirectory({status:"revoked"}),null);
});
