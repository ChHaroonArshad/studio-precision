import { attendanceTotalRows, classCapacityMetrics, recordedCardAmounts, type AttendanceTotals, type GymReport } from "./model";
import { trainerLabel } from "../trainers/routes";
import { workloadMetrics, workloadPageSize, type TrainerWorkloadReport } from "../trainers/workload";

type Cell = string | number | bigint;

export function encodeCsvCell(value: Cell) {
  if (typeof value !== "string") {
    const numeric = String(value);
    // Spreadsheet programs round numbers beyond 15 digits. Keep those values as exact text.
    return /^-?\d{16,}$/.test(numeric) ? `"'${numeric}"` : numeric;
  }
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f]/g," ");
  const dangerous = /^[\s\p{Cf}]*[=+\-@]/u.test(text.normalize("NFKC"));
  return '"' + (dangerous ? "'" : "") + text.replaceAll('"','""') + '"';
}

export function buildTrainerWorkloadCsv(report: TrainerWorkloadReport) {
  const rows: Cell[][] = [["Trainer", "Roster status", "From", "Through", "Timezone", "Metric", "Value"]];
  for (const row of report.rows.slice(0, workloadPageSize)) {
    for (const { label, value } of workloadMetrics(row)) {
      rows.push([trainerLabel(row.trainer_name, row.trainer_id), row.trainer_status,
        report.from, report.to, report.timezone, label, value ?? ""]);
    }
  }
  return rows.map((item) => item.map(encodeCsvCell).join(",")).join("\r\n") + "\r\n";
}

export function buildReportCsv(report: GymReport) {
  const rows: Cell[][] = [
    ["Section","Metric","From","Through","Currency","Minor unit digits","Value"],
  ];
  function counts(section: string,values: Record<string,number|undefined>) {
    for (const [key,value] of Object.entries(values)) if(value!==undefined) rows.push([section,key,report.from,report.to,"","",value]);
  }
  counts("Membership",report.membership);
  for (const month of report.attrition ?? []) {
    const { month: from, through, ...metrics } = month;
    for (const [metric, value] of Object.entries(metrics)) {
      rows.push(["Monthly membership attrition · opening cohort",metric,from,through,"","",value ?? ""]);
    }
  }
  if(report.sold!==undefined) counts("Membership",{recognized_sales:report.sold});
  if(report.registrations!=null) counts("Member registrations",{registered:report.registrations});
  if(report.plan) rows.push(["Scope","Plan",report.from,report.to,"","",report.plan_options?.find(plan=>plan.id===report.plan)?.name??report.plan]);
  counts("Attendance",{visits:report.attendance});
  if(!report.plan) {
    counts("Workout",report.workouts);
    counts("Trainer assignments",report.trainers);
    counts("Classes",report.classes);
    const capacity = classCapacityMetrics(report.classes);
    counts("Classes", { available_seats: capacity.available_seats });
    if (capacity.utilization_percent !== null) counts("Classes", { utilization_percent: capacity.utilization_percent });
  }
  for (const plan of report.plans) rows.push(["Active plan",plan.plan_name,report.from,report.to,"","",plan.members]);
  for (const day of report.trend) {
    rows.push(["Attendance trend","visits",day.day,day.through,"","",day.attendance]);
    if(!report.plan) rows.push(["Workout trend","completed",day.day,day.through,"","",day.completions]);
    if(report.registrations!=null&&day.registrations!==undefined) rows.push(["Registration trend","registered",day.day,day.through,"","",day.registrations]);
  }
  for (const method of report.methods??[]) {
    for(const key of ["gross","reversed","net"] as const) {
      rows.push(["Collections by method (minor units)",method.method+"_"+key,report.from,report.to,method.currency,method.digits,BigInt(method[key])]);
    }
  }
  for (const month of report.monthly??[]) {
    rows.push(["Monthly collections (minor units)","net",month.month,"",month.currency,month.digits,BigInt(month.net)]);
  }
  for (const entry of report.money) {
    const cards=recordedCardAmounts(report,entry);
    const amounts = {gross:entry.gross,reversed:entry.reversed,net:entry.net,cash:entry.cash,bank_transfer:entry.bank,
      online:cards.online,external_card:cards.external,
      billed_through_date:entry.billed,outstanding_through_date:entry.outstanding};
    for (const [key,value] of Object.entries(amounts)) {
      rows.push(["Money (minor units)",key,report.from,report.to,entry.currency,entry.digits,BigInt(value)]);
    }
    for (const [key,value] of Object.entries({obligations:entry.terms,partial:entry.partial,settled:entry.settled,reversals:entry.reversal_count})) {
      rows.push(["Finance counts",key,report.from,report.to,entry.currency,"",value]);
    }
  }
  return csv(rows);
}

export function buildFrequencyCsv(rows:readonly {full_name:string;member_number:string;visits:number}[], totals?: AttendanceTotals) {
  return csv([["Member","Member number","Visits"],...rows.map(row=>[row.full_name,row.member_number,row.visits]),
    ...(totals ? attendanceTotalRows(totals).map(([label,value])=>[label,"",value ?? "Unknown"]) : [])]);
}

function csv(rows:Cell[][]) {
  return "\ufeff"+rows.map(row=>row.map(encodeCsvCell).join(",")).join("\r\n")+"\r\n";
}
