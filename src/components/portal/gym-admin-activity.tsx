import { CalendarDays, CreditCard, ScanLine } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { PeriodHighlights } from "@/components/reports/report-overview";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref } from "@/config/portals";
import { attendanceHref } from "@/lib/attendance/filters";
import type { readAdminAttendance } from "@/lib/attendance/read";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { billingHref,billingInput,ledgerEntryLabel,paymentReceiptHref,receiptLabel } from "@/lib/billing/model";
import { readAdminPaymentHistory } from "@/lib/billing/read";
import { sessionTime } from "@/lib/classes/model";
import { memberProfileHref } from "@/lib/members/directory-filters";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { formatReportMoney,parseReportRange,reportsHref } from "@/lib/reports/model";
import { readGymReport } from "@/lib/reports/read";

type Attendance=Promise<Awaited<ReturnType<typeof readAdminAttendance>>|null>;
const itemLink="rounded-sm font-bold underline underline-offset-4 focus-visible:outline-2 [overflow-wrap:anywhere]";

export async function TodayLog({gymId,attendance}:{gymId:string;attendance:Attendance}) {
  const result=await attendance;
  return <Card className="space-y-3 p-4 sm:p-5">
    <PanelHeading title="Today’s attendance log" icon={<ScanLine aria-hidden="true" />} />
    {result?.kind==="ready"?result.rows.length?<ul className="divide-y divide-border">
      {result.rows.slice(0,5).map(row=><li key={row.member_id} className="flex flex-wrap justify-between gap-1 py-2 text-sm">
        <div className="min-w-0"><Link className={itemLink} prefetch={false} href={memberProfileHref(gymId,row.member_id)}>{row.member.full_name}</Link>
          <span className="ml-2 text-muted-foreground">{row.member.member_number}</span></div>
        <time className="tabular-nums" dateTime={row.checked_in_at}>{sessionTime(row.checked_in_at,row.timezone)}</time>
      </li>)}
    </ul>:<p className="text-sm text-muted-foreground">No check-ins today.</p>:
      <p role="status" className="text-sm text-muted-foreground">Today’s attendance is unavailable.</p>}
    <Button asChild variant="secondary"><Link prefetch={false} href={attendanceHref(gymId)}>Check in or view attendance</Link></Button>
  </Card>;
}

export async function DashboardPeriod({supabase,gymId,from,to}:{
  supabase:AuthenticatedUser["supabase"];gymId:string;from:unknown;to:unknown;
}) {
  const requested=parseReportRange(from,to);
  const report=requested?await readGymReport(supabase,gymId,requested):null;
  const ready=report?.kind==="ready"?report:null;
  const reportDates=ready?{from:ready.from,to:ready.to}:{};
  const payments=ready?await readAdminPaymentHistory(supabase,gymId,"",ready.from,ready.to,1):null;
  const base=gymPortalHref(gymId,"gym_admin");
  return <section aria-labelledby="dashboard-period" className="space-y-4">
    <Card className="space-y-3 p-4 sm:p-5">
      <PanelHeading id="dashboard-period" title="Selected-period activity" icon={<CalendarDays aria-hidden="true" />} />
      <form action={base+"#dashboard-period"} method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 gap-1 text-sm font-bold">From
          <input type="date" name="from" className={billingInput} defaultValue={ready?.from??requested?.from} max={ready?.today} /></label>
        <label className="grid min-w-0 gap-1 text-sm font-bold">Through
          <input type="date" name="to" className={billingInput} defaultValue={ready?.to??requested?.to} max={ready?.today} /></label>
        <Button type="submit">Apply period</Button>
        <Button asChild variant="secondary"><Link prefetch={false} href={base+"#dashboard-period"}>Last 30 days</Link></Button>
        <Button asChild variant="ghost"><Link prefetch={false} href={reportsHref(gymId,reportDates)}>Open full report</Link></Button>
      </form>
    </Card>
    {ready?<PeriodHighlights report={ready} />:<p role={!requested||report?.kind==="invalid"?"alert":"status"} className="text-sm text-muted-foreground">
      {!requested||report?.kind==="invalid"?"Choose a reporting period of up to 366 days ending on or before today.":
        report?.kind==="unconfigured"?"Configure your gym timezone in Gym Settings to see period activity.":
        report?.kind==="limited"?"Report request limit reached. Try again in a minute.":"Selected-period activity is unavailable."}
    </p>}
    {ready?<Card className="space-y-3 p-4 sm:p-5">
      <PanelHeading title="Recent payment entries" detail="Original payments and corrections in the selected period." icon={<CreditCard aria-hidden="true" />} />
      {payments?.kind==="ready"?payments.data.entries.length?<ul className="divide-y divide-border">
        {payments.data.entries.slice(0,5).map(row=><li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
          <div className="min-w-0"><Link prefetch={false} className={itemLink} href={paymentReceiptHref(gymId,"gym_admin",row.id,reportDates)}>
            {receiptLabel(row.receipt_number)} · {row.full_name}</Link>
            <p className="text-xs text-muted-foreground">{formatMembershipDate(row.recorded_on)} · {ledgerEntryLabel(row)}</p>
          </div>
          <strong className="tabular-nums">{formatReportMoney((row.reversal_of?"-":"")+row.amount_minor,row.currency,row.currency_minor_digits)}</strong>
        </li>)}
      </ul>:<p className="text-sm text-muted-foreground">No payment entries in this period.</p>:
        <p role="status" className="text-sm text-muted-foreground">Recent payment entries could not be loaded.</p>}
      <Button asChild variant="secondary"><Link prefetch={false} href={billingHref(gymId,"gym_admin",{view:"ledger",...reportDates})}>Open payment history</Link></Button>
    </Card>:null}
  </section>;
}
