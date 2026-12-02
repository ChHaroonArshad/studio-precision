import type { GymReport } from "./model";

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

export function buildReportCsv(report: GymReport) {
  const rows: Cell[][] = [
    ["Section","Metric","From","Through","Currency","Minor unit digits","Value"],
  ];
  function counts(section: string,values: Record<string,number>) {
    for (const [key,value] of Object.entries(values)) rows.push([section,key,report.from,report.to,"","",value]);
  }
  counts("Membership",report.membership);
  counts("Attendance",{visits:report.attendance});
  counts("Workout",report.workouts);
  counts("Trainer assignments",report.trainers);
  counts("Classes",report.classes);
  for (const plan of report.plans) rows.push(["Active plan",plan.plan_name,report.from,report.to,"","",plan.members]);
  for (const day of report.trend) {
    rows.push(["Attendance trend","visits",day.day,day.through,"","",day.attendance],
      ["Workout trend","completed",day.day,day.through,"","",day.completions]);
  }
  for (const entry of report.money) {
    const amounts = {gross:entry.gross,reversed:entry.reversed,net:entry.net,cash:entry.cash,bank_transfer:entry.bank,
      online:BigInt(entry.gross)-BigInt(entry.cash)-BigInt(entry.bank),
      billed_through_date:entry.billed,outstanding_through_date:entry.outstanding};
    for (const [key,value] of Object.entries(amounts)) {
      rows.push(["Money (minor units)",key,report.from,report.to,entry.currency,entry.digits,BigInt(value)]);
    }
    for (const [key,value] of Object.entries({obligations:entry.terms,partial:entry.partial,settled:entry.settled,reversals:entry.reversal_count})) {
      rows.push(["Finance counts",key,report.from,report.to,entry.currency,"",value]);
    }
  }
  return "\ufeff" + rows.map(row => row.map(encodeCsvCell).join(",")).join("\r\n") + "\r\n";
}
