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
const { buildReportCsv,buildFrequencyCsv,buildTrainerWorkloadCsv }=await import("../src/lib/reports/csv.ts");
const { parseReportSelection,attendanceFrequencyPage,attendancePeriods,classCapacityMetrics }=await import("../src/lib/reports/model.ts");
const { parsePlatformDirectory,platformDirectorySearch }=await import("../src/lib/platform/model.ts");
const { membershipRegisterSearch }=await import("../src/lib/memberships/register-navigation.ts");
const { scheduleInput,templateInput,workoutBatchMembers }=await import("../src/lib/workouts/model.ts");
const { parseTrainerWorkload,workloadMetrics,workloadMonthRange,workloadHref }=await import("../src/lib/trainers/workload.ts");

const plan="5a9c96c7-c804-4db0-b909-911127a25f85";
const member="9d857d05-3155-40d9-8284-19f56c3a939e";
const from="2026-11-01", to="2026-11-30";

test("Trainer workload bounds filters and month dates, and exports the same values as the report", () => {
  assert.deepEqual(parseTrainerWorkload(from, to, member.toUpperCase(), undefined), { from, to, trainer: member, page: 1 });
  assert.equal(parseTrainerWorkload(from, to, member, "2"), null);
  assert.equal(parseTrainerWorkload(from, to, undefined, "1001"), null);
  assert.equal(parseTrainerWorkload(from, to, [member], undefined), null);
  assert.equal(parseTrainerWorkload(to, from, member, undefined), null);
  assert.deepEqual(workloadMonthRange("2024-02-01", "2024-03-01"), { from: "2024-02-01", to: "2024-02-29" });
  assert.deepEqual(workloadMonthRange(from, "2026-11-07"), { from, to: "2026-11-07" });
  assert.equal(workloadMonthRange(from, "2026-10-31"), null);
  assert.match(workloadHref(plan, { from, to, page: 2 }, true), /\/export\?view=trainer-workload&from=2026-11-01&to=2026-11-30&page=2$/);
  const row = { trainer_id: member, trainer_name: "=1", trainer_status: "revoked", current_members: 0,
    scheduled: 3, completed: 1, cancelled: 1, scheduled_minutes: 121, completed_minutes: 40,
    capacity: 8, bookings: 2, held: 1, workouts_issued: 1, workouts_completed: 0,
    assignments_started: 2, assignments_ended: 1, assignments_at_close: 1 };
  assert.equal(workloadMetrics(row).find(metric => metric.label === "Booking utilization (%)").value, 12.5);
  assert.equal(workloadMetrics({ ...row, capacity: 0 }).find(metric => metric.label === "Booking utilization (%)").value, null);
  const csv = buildTrainerWorkloadCsv({ from, to, timezone: "Asia/Karachi", rows: [row] });
  assert.match(csv, /"'=1","revoked","2026-11-01","2026-11-30","Asia\/Karachi","Booking utilization \(%\)",12\.5/);
  assert.match(csv, /"Assignments at period close",1/);
});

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

test("attendance shortcuts use calendar dates and Monday week boundaries across a year change", () => {
  assert.deepEqual(attendancePeriods("2027-01-01"), [
    {label:"Today",from:"2027-01-01",to:"2027-01-01"},
    {label:"Week to date",from:"2026-12-28",to:"2027-01-01"},
    {label:"Month to date",from:"2027-01-01",to:"2027-01-01"},
  ]);
});

test("completed-session capacity uses the same rates and unfilled seats in CSV", () => {
  const classes = { capacity:3, occupied:1 };
  assert.deepEqual(classCapacityMetrics(classes), { available_seats:2, utilization_percent:33.3 });
  assert.deepEqual(classCapacityMetrics({ capacity:0, occupied:0 }), { available_seats:0, utilization_percent:null });
  assert.deepEqual(classCapacityMetrics({ capacity:3, occupied:4 }), { available_seats:0, utilization_percent:133.3 });
  const report = { from,to, classes, membership:{}, attendance:0, workouts:{}, trainers:{}, plans:[], trend:[], money:[] };
  const csv = buildReportCsv(report);
  assert.match(csv, /"Classes","available_seats",.*2\r\n/);
  assert.match(csv, /"Classes","utilization_percent",.*33\.3\r\n/);
  assert.doesNotMatch(buildReportCsv({ ...report,classes:{capacity:0,occupied:0} }), /"utilization_percent"/);
  assert.doesNotMatch(buildReportCsv({ ...report,plan }), /"Classes"/);
});

test("protected directory return links preserve only validated filters", () => {
  const query = membershipRegisterSearch({ q:" A&B ",status:"expired",sort:"expiry",plan,page:"3",from,to,allocationsPage:"4",returnTo:"https://example.test" });
  assert.equal(query, "?q=A%26B&status=expired&sort=expiry&plan=" + plan + "&from=" + from + "&to=" + to + "&page=3");
  assert.equal(membershipRegisterSearch({ status:"admin",plan:"invalid",from:"2026-02-29",page:"99999" }), "");
  const selection = parsePlatformDirectory({status:"suspended",sort:"newest",from,to});
  assert.equal(platformDirectorySearch("A&B",2,selection), "?q=A%26B&page=2&status=suspended&sort=newest&from="+from+"&to="+to);
});
