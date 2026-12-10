import { CalendarDays, ChartNoAxesCombined, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { LedgerFilters } from "@/components/billing/ledger-filters";
import { PrintReceiptButton } from "@/components/billing/print-receipt-button";
import { OperationHeader,PanelHeading } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { ReportReconciliation } from "@/components/reports/reconciliation";
import { AttendanceFrequency } from "@/components/reports/attendance-frequency";
import { ReportOverview } from "@/components/reports/report-overview";
import { TrainerWorkloadReportView } from "@/components/reports/trainer-workload-report";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { readAttendanceClock } from "@/lib/attendance/read";
import { requireGymRole } from "@/lib/auth/gym-access";
import { defaultLedgerFilters,parseLedgerFilters,type LedgerFilters as LedgerSelection } from "@/lib/billing/model";
import { attendanceFrequencyPage,attendancePeriods,parseReportRange,parseReportSelection,reportsHref,type GymReport,type ReportQuery,type ReportRange } from "@/lib/reports/model";
import { readGymReport } from "@/lib/reports/read";
import { parseTrainerWorkload, workloadHref } from "@/lib/trainers/workload";

export const metadata:Metadata={title:"Reports & reconciliation",robots:{index:false}};
type Props={params:Promise<{gymId:string}>;searchParams:Promise<ReportQuery>};
const input="h-11 min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:text-sm";
const ledgerPage=(value:unknown)=>typeof value==="string"&&/^[1-9]\d{0,2}$/.test(value)?Math.min(101,Number(value)):1;

function defaultFrom(to:string) {
  return new Date(Math.max(Date.parse("0001-01-01"),Date.parse(to)-29*86_400_000)).toISOString().slice(0,10);
}

function Filters({gymId,range,today,view,search,plan,plans,ledgerFilters}:{
  gymId:string;range:ReportRange;today?:string;view?:"ledger"|"attendance";search:string;plan?:string;
  plans?:GymReport["plan_options"];ledgerFilters:LedgerSelection;
}) {
  const base=reportsHref(gymId);
  const hrefParams={view,plan,...(view==="ledger"?{q:search,...ledgerFilters}:{})};
  return <Card className="min-w-0 space-y-3 rounded-2xl p-4 sm:p-5">
    <PanelHeading title="Reporting period" icon={<CalendarDays aria-hidden="true" />} />
    <form action={base} method="get" className="flex min-w-0 flex-wrap items-end gap-3">
      {view?<input name="view" value={view} type="hidden" />:null}
      {plans?<label className="grid min-w-0 max-w-full gap-1.5 text-sm font-bold">Membership plan
        <select className={input+" max-w-full"} name="plan" defaultValue={plan??""}>
          <option value="">All plans</option>
          {plans.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </label>:plan?<input name="plan" value={plan} type="hidden" />:null}
      <label className="grid min-w-0 gap-1.5 text-sm font-bold">From<input type="date" name="from" className={input} defaultValue={range.from??""} max={today} /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-bold">Through<input type="date" name="to" className={input} defaultValue={range.to??""} max={today} /></label>
      {view==="ledger"?<label className="grid min-w-0 basis-full gap-1.5 text-sm font-bold sm:basis-52 sm:flex-1">Find a member
        <input type="search" name="q" className={input} defaultValue={search} maxLength={120} placeholder="Name or member number" />
      </label>:null}
      {view==="ledger"?<LedgerFilters filters={ledgerFilters} />:null}
      <Button type="submit">Apply filters</Button>
      <Button asChild variant="secondary"><Link prefetch={false} href={reportsHref(gymId,hrefParams)}>Last 30 days</Link></Button>
      {today && view === "attendance" ? attendancePeriods(today).map(({ label, from, to }) =>
        <Button key={label} asChild variant="ghost"><Link prefetch={false} href={reportsHref(gymId,{...hrefParams,from,to})}
          aria-current={range.from === from && range.to === to ? "true" : undefined}>{label}</Link></Button>
      ) : today?<Button asChild variant="ghost"><Link prefetch={false} href={reportsHref(gymId,{...hrefParams,from:today.slice(0,7)+"-01",to:today})}>Month to date</Link></Button>:null}
    </form>
  </Card>;
}

async function Content({params,searchParams}:Props) {
  await connection();
  const [{gymId},query]=await Promise.all([params,searchParams]);
  const access=await requireGymRole(gymId,"gym_admin");
  if(access.kind!=="authorized") return <PortalAccessMessage unavailable={access.kind==="unavailable"} />;
  const {gymId:gym,gymName}=access.membership;
  if (query.view === "trainer-workload") return <TrainerWorkloadReportView gymId={gym} gymName={gymName} supabase={access.supabase}
    selection={query.plan === undefined ? parseTrainerWorkload(query.from, query.to, query.trainer, query.page) : null} />;
  const view=query.view==="ledger"||query.view==="attendance"?query.view:undefined;
  const ledger=view==="ledger";
  const requested=parseReportSelection(query.from,query.to,ledger?undefined:query.plan);
  const plan=requested?.plan;
  const ledgerFilters=ledger?parseLedgerFilters(query):defaultLedgerFilters;
  const frequencyPage=attendanceFrequencyPage(query.page);
  const search=ledger&&typeof query.q==="string"?query.q.trim().slice(0,120):"";
  const report=!view&&requested?await readGymReport(access.supabase,gym,requested):null;
  const clock=view&&requested?await readAttendanceClock(access.supabase,gym):null;
  const today=report?.kind==="ready"?report.today:clock?.kind==="ready"?clock.today:undefined;
  const to=report?.kind==="ready"?report.to:requested?.to??today;
  const from=report?.kind==="ready"?report.from:requested?.from??(to&&defaultFrom(to));
  const invalid=!requested||report?.kind==="invalid"||!parseReportRange(from,to)||!!(today&&to&&to>today);
  const detail=report?.kind==="unconfigured"||clock?.kind==="unconfigured"?"Configure the gym timezone in Gym Settings to run reports."
    :report?.kind==="pending"?"Reporting is awaiting database activation."
    :report?.kind==="limited"?"Report request limit reached. Try again in a minute.":"The report is unavailable. Reload and try again.";
  return <PortalShell gymId={gym} backHref={gymPortalHref(gym,"gym_admin")} backLabel="Gym Admin" operational>
    <OperationHeader gym={gymName} title="Reports & reconciliation" emblem={<ChartNoAxesCombined />}
      detail="Review gym activity, membership trends, and recorded collections by reporting period."
      actions={report?.kind==="ready"?<>
        <Button asChild variant="secondary"><a href={reportsHref(gym,{from,to,plan},true)}><Download aria-hidden="true" />Export summary CSV</a></Button>
        <PrintReceiptButton />
      </>:null} />
    <div className="mt-5 space-y-5">
      <nav aria-label="Report views" className="flex flex-wrap gap-2">
        <Button variant={view?"secondary":"primary"} asChild><Link prefetch={false} aria-current={view?undefined:"page"} href={reportsHref(gym,{from,to,plan})}>Overview</Link></Button>
        <Button variant={view==="attendance"?"primary":"secondary"} asChild><Link prefetch={false} aria-current={view==="attendance"?"page":undefined} href={reportsHref(gym,{view:"attendance",from,to,plan})}>Attendance frequency</Link></Button>
        <Button variant={ledger?"primary":"secondary"} asChild><Link prefetch={false} aria-current={ledger?"page":undefined} href={reportsHref(gym,{view:"ledger",from,to})}>Payment reconciliation</Link></Button>
        <Button variant="secondary" asChild><Link prefetch={false} href={workloadHref(gym, { from, to })}>Trainer workload</Link></Button>
      </nav>
      <Filters gymId={gym} range={{from,to}} today={today} view={view} search={search} plan={plan}
        plans={report?.kind==="ready"?report.plan_options:undefined} ledgerFilters={ledgerFilters??defaultLedgerFilters} />
      {invalid||!ledgerFilters?<p role="alert" className="rounded-xl border border-border bg-surface-raised p-4 text-sm font-semibold text-danger">
        {!ledgerFilters?"Choose supported payment filters.":"Choose a period of up to 366 days ending on or before today in the gym timezone and an available plan."}</p>:
        report?.kind==="plan_unavailable"?<p role="status" className="rounded-xl border border-border bg-surface-raised p-4 text-sm">
          This plan is unavailable for the selected gym. <Link prefetch={false} className="underline" href={reportsHref(gym,{from,to})}>Clear plan filter</Link>
        </p>:
        report?.kind==="ready"?<section data-print-document aria-label="Report summary">
          <div className="mb-4 hidden print:block"><h2 className="text-xl font-extrabold">{gymName} · Report summary</h2>
            <p>{report.from} through {report.to} · {report.timezone}</p>
            <p>Membership plan · {report.plan
              ? report.plan_options?.find(({ id }) => id === report.plan)?.name ?? "Selected plan"
              : "All plans"}</p></div>
          <ReportOverview report={report} />
        </section>:
        ledger&&clock?.kind==="ready"&&from&&to?<ReportReconciliation supabase={access.supabase} gymId={gym} from={from} to={to}
          search={search} page={ledgerPage(query.page)} filters={ledgerFilters} />:
        view==="attendance"&&clock?.kind==="ready"&&from&&to?<AttendanceFrequency client={access.supabase} gymId={gym} from={from} to={to} plan={plan??null} page={frequencyPage} />:
        <p role="status" className="rounded-xl border border-border bg-surface-raised p-4 text-sm font-semibold text-muted-foreground">{detail}</p>}
    </div>
  </PortalShell>;
}

export default function ReportsPage(props:Props) {
  return <Suspense fallback={<main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-8" aria-busy="true">
    <p role="status" className="text-sm font-semibold text-muted-foreground">Loading reports…</p>
    <Skeleton className="h-32 w-full rounded-2xl motion-reduce:animate-none" />
    <Skeleton className="h-48 w-full rounded-2xl motion-reduce:animate-none" />
  </main>}><Content {...props} /></Suspense>;
}
