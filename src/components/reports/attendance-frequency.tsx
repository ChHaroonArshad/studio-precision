import { ScanLine } from "lucide-react";
import Link from "next/link";

import { PrintReceiptButton } from "@/components/billing/print-receipt-button";
import { PanelHeading } from "@/components/operations/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { memberProfileHref } from "@/lib/members/directory-filters";
import { attendanceFrequencyPageSize,attendanceTotalRows,reportsHref } from "@/lib/reports/model";
import { readAttendanceFrequency } from "@/lib/reports/read";

export async function AttendanceFrequency({client,gymId,from,to,plan,page}: {
  client:AuthenticatedUser["supabase"]; gymId:string; from:string; to:string; plan:string|null; page:number;
}) {
  const result=await readAttendanceFrequency(client,gymId,from,to,plan,page);
  const query={view:"attendance",from,to,plan:plan??undefined,page};
  const link=(next:number)=>reportsHref(gymId,{...query,page:next})+"#attendance-frequency";
  return <Card id="attendance-frequency" className="scroll-mt-24 space-y-3 p-4 sm:p-5">
    <PanelHeading title="Attendance frequency" detail="Visits recorded per member. A plan filter counts visits within the dates of a term for that plan."
      icon={<ScanLine aria-hidden="true" />} />
    {result.kind==="ready" ? <>
      <form action={reportsHref(gymId)} method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="attendance" /><input type="hidden" name="from" value={from} /><input type="hidden" name="to" value={to} />
        <label className="grid min-w-0 max-w-full gap-1.5 text-sm font-bold">Plan at time of visit
          <select name="plan" defaultValue={plan??""} className="h-11 min-w-0 max-w-full rounded-lg border border-border-strong bg-surface-raised px-3 focus-visible:outline-2">
            <option value="">All plans and visits without a term</option>
            {result.plans.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        <Button type="submit" variant="secondary">Filter by plan</Button>
      </form>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button asChild variant="secondary"><a href={reportsHref(gymId,query,true)}>Export this page CSV</a></Button><PrintReceiptButton />
      </div>
      <div data-print-document>
      <div className="mb-3 hidden print:block">
        <h2 className="text-lg font-extrabold">Attendance frequency</h2>
        <p className="text-sm">{from} through {to} · {result.plans.find(row=>row.id===plan)?.name??"All plans"} · Page {page}</p>
      </div>
      {result.totals ? <div className="mb-4">
        <dl className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-background/50 p-3 sm:grid-cols-3 lg:grid-cols-4">
          {attendanceTotalRows(result.totals).map(([label,value]) => <div key={label}>
            <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
            <dd className="text-base font-bold tabular-nums">{value?.toLocaleString("en") ?? "Unknown"}</dd>
          </div>)}
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">Minute totals use completed visits with a recorded checkout. Open and legacy visits have unknown duration.</p>
      </div> : null}
      {result.rows.length ? <table className="w-full table-fixed text-left text-sm">
        <thead><tr className="border-b border-border"><th scope="col" className="py-2">Member</th><th scope="col" className="w-20 py-2 text-right">Visits</th></tr></thead>
        <tbody>{result.rows.slice(0,attendanceFrequencyPageSize).map(row=><tr key={row.id} className="border-b border-border">
          <th scope="row" className="py-2 [overflow-wrap:anywhere]">
            <Link href={memberProfileHref(gymId,row.id)} prefetch={false} className="rounded-sm underline underline-offset-4 focus-visible:outline-2">{row.full_name}</Link>
            <span className="block text-xs font-medium text-muted-foreground">{row.member_number}</span>
          </th>
          <td className="py-2 text-right font-bold tabular-nums">{row.visits}</td>
        </tr>)}</tbody>
      </table> : <p className="text-sm text-muted-foreground">No visits match this period and plan on this page.</p>}
      </div>
      {page>1 || result.rows.length>attendanceFrequencyPageSize ? <nav aria-label="Attendance frequency pages" className="flex flex-wrap gap-2">
        {page>1 ? <Button asChild variant="secondary"><Link prefetch={false} href={link(page-1)}>Previous page</Link></Button> : null}
        {page<10000 && result.rows.length>attendanceFrequencyPageSize ? <Button asChild variant="secondary"><Link prefetch={false} href={link(page+1)}>Next page</Link></Button> : null}
      </nav> : null}
    </> : <p role="status" className="text-sm text-muted-foreground">{result.kind==="limited"?"Report request limit reached. Try again in a minute.":
      result.kind==="plan_unavailable"?"This plan is unavailable for the selected gym.":result.kind==="invalid"?"Choose a valid reporting period.":
      result.kind==="unconfigured"?"Set the gym timezone to run this report.":"Attendance frequency could not be loaded."}
      {result.kind==="plan_unavailable" ? <Link className="ml-2 underline" href={reportsHref(gymId,{view:"attendance",from,to})}>Clear plan filter</Link> : null}
    </p>}
  </Card>;
}
