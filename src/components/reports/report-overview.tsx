import { Activity, CalendarDays, CircleDollarSign, Dumbbell, ListChecks } from "lucide-react";
import type { ReactNode } from "react";

import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Card } from "@/components/ui/card";
import { paymentMethodName } from "@/lib/billing/model";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { classCapacityMetrics,formatReportMoney,recordedCardAmounts,type GymReport } from "@/lib/reports/model";

const whole = new Intl.NumberFormat("en");
const number = (value: number) => whole.format(value);
const zeroAmount = BigInt(0);
const barPrecision = BigInt(1000);

function Metric({label,value,note}:{label:string;value:string;note?:string}) {
  return <div className="min-w-0 rounded-xl border border-border bg-surface-raised p-3.5 sm:p-4">
    <dt className="text-xs font-bold text-muted-foreground">{label}</dt>
    <dd className="mt-1 text-lg font-extrabold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-xl">{value}
      {note?<span className="mt-1 block text-xs leading-relaxed font-medium tracking-normal text-muted-foreground">{note}</span>:null}</dd>
  </div>;
}

function Panel({id,title,detail,icon,children}:{id?:string;title:string;detail?:string;icon:ReactNode;children:ReactNode}) {
  return <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
    <PanelHeading id={id} title={title} detail={detail} icon={icon} />
    {children}
  </Card>;
}

function Trend({report,title,field}:{report:GymReport;title:string;field:"attendance"|"completions"|"registrations"}) {
  const total = report.trend.reduce((sum,row) => sum + (row[field]??0),0);
  const max = Math.max(1,...report.trend.map(row => row[field]??0));
  return <Panel title={title} detail={report.grain===1?"Daily totals":"Totals by reporting week"} icon={<Activity aria-hidden="true" />}>
    <p className="text-2xl font-extrabold tabular-nums">{number(total)}</p>
    {total>0?<figure>
      <div aria-hidden="true" className="flex h-24 items-end gap-[2px] border-b border-border px-0.5 sm:h-28 sm:gap-1">
        {report.trend.map(row => <span key={row.day} className={field==="attendance"?"min-w-0 flex-1 rounded-t-sm bg-sage-deep":"min-w-0 flex-1 rounded-t-sm bg-gold-deep"}
          title={formatMembershipDate(row.day)+": "+number(row[field]??0)} style={{height:`${Math.max(row[field] ? 5 : 0,100*(row[field]??0)/max)}%`}} />)}
      </div>
      <figcaption className="mt-2 flex flex-wrap justify-between gap-1 text-xs font-semibold text-muted-foreground">
        <time dateTime={report.from}>{formatMembershipDate(report.from)}</time>
        <time dateTime={report.to}>{formatMembershipDate(report.to)}</time>
      </figcaption>
    </figure>:<p className="rounded-lg bg-background/70 p-3 text-sm text-muted-foreground">No activity in this period.</p>}
    <details className="rounded-lg border border-border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-bold">View trend data</summary>
      <table className="mt-2 w-full text-left tabular-nums">
        <thead><tr className="border-b border-border"><th scope="col" className="py-2">Period</th><th scope="col" className="py-2 text-right">Total</th></tr></thead>
        <tbody>{report.trend.map(row => <tr className="border-b border-border/70" key={row.day}>
          <th scope="row" className="py-1.5 font-medium">{formatMembershipDate(row.day)}{row.through!==row.day?" – "+formatMembershipDate(row.through):""}</th>
          <td className="text-right font-semibold">{number(row[field]??0)}</td></tr>)}</tbody>
      </table>
    </details>
  </Panel>;
}

function MonthlyCollections({rows}:{rows:NonNullable<GymReport["monthly"]>}) {
  if (!rows.length) return null;
  const monthlyDate=new Intl.DateTimeFormat("en",{month:"long",year:"numeric",timeZone:"UTC"});
  const maxByCurrency=new Map<string,bigint>();
  for (const row of rows) {
    const key=row.currency+":"+row.digits;
    const magnitude=BigInt(row.net.replace(/^-/,""));
    if(magnitude>(maxByCurrency.get(key)??zeroAmount)) maxByCurrency.set(key,magnitude);
  }
  return <Panel title="Monthly collections" detail="Net payments after reversals. Bar lengths are scaled separately for each currency."
    icon={<CalendarDays aria-hidden="true" />}>
    <ul className="divide-y divide-border">
      {rows.map(row=>{
        const key=row.currency+":"+row.digits;
        const magnitude=BigInt(row.net.replace(/^-/,""));
        const max = maxByCurrency.get(key);
        const ratio = max ? Number(magnitude * barPrecision / max) / 10 : 0;
        return <li key={row.month+":"+key} className="space-y-1.5 py-2 text-sm">
          <div className="flex flex-wrap justify-between gap-1">
            <time dateTime={row.month}>{monthlyDate.format(new Date(row.month))}</time>
            <span className="font-bold tabular-nums">{formatReportMoney(row.net,row.currency,row.digits)}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-muted" aria-hidden="true">
            <div className={row.net.startsWith("-")?"h-2 rounded-full bg-gold-deep":"h-2 rounded-full bg-sage-deep"} style={{width:ratio+"%"}} />
          </div>
        </li>;
      })}
    </ul>
  </Panel>;
}

export function PeriodHighlights({report}:{report:GymReport}) {
  return <div className="min-w-0 space-y-4">
    <Panel title="Collections and membership activity" detail="Collections use the selected dates. Billed and outstanding totals are snapshots at period close."
      icon={<CircleDollarSign aria-hidden="true" />}>
      <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {report.registrations!=null?<Metric label="New registrations" value={number(report.registrations)} />:null}
        {report.sold!==undefined?<Metric label="Membership sales" value={number(report.sold)} note="Obligations recognized in the period" />:null}
        <Metric label="Renewal terms started" value={number(report.membership.renewals)} />
      </dl>
      {report.money.length ? report.money.map(entry=>{
        const amount=(value:string)=>formatReportMoney(value,entry.currency,entry.digits);
        return <dl key={entry.currency+":"+entry.digits} className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
          <Metric label="Net collections" value={amount(entry.net)} /><Metric label="Billed through period close" value={amount(entry.billed)} />
          <Metric label="Outstanding through period close" value={amount(entry.outstanding)} />
        </dl>;
      }) : <p className="text-sm text-muted-foreground">No collections or recognized obligations in this scope.</p>}
    </Panel>
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <Trend report={report} title="Attendance trend" field="attendance" />
      {report.registrations!=null?<Trend report={report} title="Member growth" field="registrations" />:null}
    </div>
    <MonthlyCollections rows={report.monthly??[]} />
  </div>;
}

export function ReportOverview({report}:{report:GymReport}) {
  const {membership,classes,trainers,workouts} = report;
  const { available_seats, utilization_percent } = classCapacityMetrics(classes);
  const utilization=utilization_percent === null ? "—" : new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(utilization_percent) + "%";
  return <div className="space-y-5">
    {/* // MOTION: Reveal the operational sections in reading order using the shared reduced-motion-aware transition. */}
    <OperationReveal>
      <Panel id="membership-report" title="Memberships" detail={`Member term status at the close of ${formatMembershipDate(report.to)}.`} icon={<ListChecks aria-hidden="true" />}>
        <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Metric label="Active" value={number(membership.active)} /><Metric label="Expired" value={number(membership.expired)} />
          <Metric label="Upcoming" value={number(membership.upcoming)} /><Metric label="Renewals started in period" value={number(membership.renewals)} />
          {membership.suspended!==undefined?<Metric label="Suspended" value={number(membership.suspended)}/>:null}
          {membership.cancelled!==undefined?<Metric label="Cancelled" value={number(membership.cancelled)}/>:null}
          {membership.cancellations!==undefined?<Metric label="Cancellation events in period" value={number(membership.cancellations)}/>:null}
          {report.sold!==undefined?<Metric label="Membership sales" value={number(report.sold)} note="Obligations recognized in the period" />:null}
          {report.registrations!=null?<Metric label="New registrations" value={number(report.registrations)} />:null}
        </dl>
        {report.plans.length?<table className="w-full table-fixed text-left text-sm">
          <caption className="border-b border-border py-2 text-left font-extrabold">Active members by plan</caption>
          <thead><tr className="text-muted-foreground"><th scope="col" className="py-2">Plan snapshot</th><th scope="col" className="w-24 py-2 text-right">Members</th></tr></thead>
          <tbody>{report.plans.map(plan => <tr key={plan.plan_name} className="border-t border-border">
            <th scope="row" className="py-2.5 font-semibold [overflow-wrap:anywhere]">{plan.plan_name}</th>
            <td className="text-right font-bold tabular-nums">{number(plan.members)}</td>
          </tr>)}</tbody>
        </table>:<p className="text-sm text-muted-foreground">No active plans at the close of this period.</p>}
        <div className="space-y-3 border-t border-border pt-4">
          <h3 className="font-extrabold">Monthly membership attrition</h3>
          <p className="text-sm text-muted-foreground">Of the distinct members eligible when the gym-local month opened, this is the share who were no longer eligible at the close. New entrants are excluded. A plan filter selects the opening cohort. Switching to another eligible plan counts as retained.</p>
          {report.attrition === undefined ? <p className="text-sm text-muted-foreground">Monthly attrition is unavailable.</p>
            : report.attrition.length === 0 ? <p className="text-sm text-muted-foreground">Select a period containing a complete calendar month.</p>
              : <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{report.attrition.map(row => <li key={row.month} className="rounded-xl border border-border p-3">
                <h4 className="text-sm font-bold">{formatMembershipDate(row.month)} – {formatMembershipDate(row.through)}</h4>
                <p className="my-2 font-extrabold tabular-nums">{row.attrition_percent === null ? "No eligible opening members" : `${row.attrition_percent}% attrition`}</p>
                <dl className="grid grid-cols-2 gap-2 text-sm tabular-nums">
                  <div><dt>Opening cohort</dt><dd className="font-semibold">{row.opening}</dd></div>
                  <div><dt>Retained</dt><dd className="font-semibold">{row.retained}</dd></div>
                  <div><dt>Suspended</dt><dd className="font-semibold">{row.suspended}</dd></div>
                  <div><dt>Cancelled</dt><dd className="font-semibold">{row.cancelled}</dd></div>
                  <div><dt>Expired</dt><dd className="font-semibold">{row.expired}</dd></div>
                  <div><dt>Archived</dt><dd className="font-semibold">{row.archived}</dd></div>
                </dl>
              </li>)}</ol>}
        </div>
      </Panel>
    </OperationReveal>

    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <Trend report={report} title="Attendance trend" field="attendance" />
      {report.registrations!=null?<Trend report={report} title="Member growth" field="registrations" />:null}
      {!report.plan?<Trend report={report} title="Workout completions" field="completions" />:null}
    </div>

    {!report.plan?<div className="grid min-w-0 gap-4 xl:grid-cols-2">
      <Panel title="Training activity" detail="Assignments in effect at period close and workouts scheduled or completed during the period." icon={<Dumbbell aria-hidden="true" />}>
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <Metric label="Primary assignments" value={number(trainers.active)} /><Metric label="Assigned Trainers" value={number(trainers.coaches)} />
          <Metric label="Assignments started" value={number(trainers.started)} /><Metric label="Assignments ended" value={number(trainers.ended)} />
          <Metric label="Workouts scheduled" value={number(workouts.scheduled)} /><Metric label="Workouts completed" value={number(workouts.completed)} />
        </dl>
      </Panel>
      <Panel title="Classes" detail="Utilization uses bookings held when completed sessions closed. Bookings do not measure attendance." icon={<CalendarDays aria-hidden="true" />}>
        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <Metric label="Sessions scheduled" value={number(classes.sessions)} /><Metric label="Sessions completed" value={number(classes.completed)} />
          <Metric label="Sessions cancelled" value={number(classes.class_cancelled)} /><Metric label="Bookings recorded" value={number(classes.bookings)} />
          <Metric label="Booking cancellations" value={number(classes.member_cancelled)} /><Metric label="Seats affected by class cancellations" value={number(classes.class_cancelled_seats)} />
          <Metric label="Unfilled seats at close" value={number(available_seats)} note="Completed sessions" />
          <Metric label="Capacity utilization" value={utilization} note={`${number(classes.occupied)} held seats of ${number(classes.capacity)}`} />
        </dl>
      </Panel>
    </div>:null}

    <OperationReveal delay={0.04}>
      <Panel id="finance-report" title="Collections and obligations" detail="Collections are ledger entries recorded during the period. Balances include terms begun by period close." icon={<CircleDollarSign aria-hidden="true" />}>
        {report.money.map(entry => {
          const amount = (value:string) => formatReportMoney(value,entry.currency,entry.digits);
          const cards=recordedCardAmounts(report,entry);
          return <section key={entry.currency+":"+entry.digits} className="space-y-3 border-t border-border pt-4" aria-label={entry.currency+" amounts"}>
            <h3 className="text-base font-extrabold">{entry.currency}</h3>
            <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <Metric label="Gross recorded" value={amount(entry.gross)} />
              <Metric label="Amounts reversed" value={amount(entry.reversed)} note={number(entry.reversal_count)+" reversal entries"} />
              <Metric label="Net recorded collections" value={amount(entry.net)} />
              <Metric label="Outstanding obligations" value={amount(entry.outstanding)} />
              <Metric label="Cash recorded" value={amount(entry.cash)} /><Metric label="Bank transfers recorded" value={amount(entry.bank)} />
              <Metric label="Online collections" value={amount(cards.online)} /><Metric label="External card recorded" value={amount(cards.external)} />
              <Metric label="Billed through period close" value={amount(entry.billed)} />
              <Metric label="Partially paid terms" value={number(entry.partial)} note={number(entry.settled)+" settled of "+number(entry.terms)+" terms"} />
            </dl>
          </section>;
        })}
        {!report.money.length?<p className="text-sm text-muted-foreground">No payment entries or membership obligations to report.</p>:null}
      </Panel>
    </OperationReveal>
    {!!report.methods?.length&&<Panel title="Collections by payment method" detail="Net reflects the original payments and linked reversals recorded in the selected period."
      icon={<CircleDollarSign aria-hidden="true" />}>
      <ul className="divide-y divide-border">{report.methods.map(row=><li key={row.currency+row.digits+row.method}
        className="flex flex-wrap items-center justify-between gap-1 py-2 text-sm">
        <span>{paymentMethodName(row.method)}</span>
        <span className="font-bold tabular-nums">{formatReportMoney(row.net,row.currency,row.digits)}</span>
      </li>)}</ul>
    </Panel>}
    <MonthlyCollections rows={report.monthly??[]} />
  </div>;
}
