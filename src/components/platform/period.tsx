import { Activity } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { Card } from "@/components/ui/card";
import { formatMembershipDate } from "@/lib/memberships/dates";
import type { PlatformDashboard } from "@/lib/platform/model";

const number=new Intl.NumberFormat("en");

export function PlatformPeriod({period}:{period:NonNullable<PlatformDashboard["period"]>}) {
  const max=Math.max(1,...period.trend.map(row=>row.registrations),...period.trend.map(row=>row.active??0));
  return <Card className="mt-5 min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
    <PanelHeading title="Tenant growth" detail={formatMembershipDate(period.from)+" to "+formatMembershipDate(period.to)+" in UTC"}
      icon={<Activity aria-hidden="true" />} />
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div><dt className="text-sm font-bold">New registrations</dt><dd className="text-2xl font-extrabold tabular-nums">{number.format(period.registrations)}</dd></div>
      <div><dt className="text-sm font-bold">Active gyms at period close</dt><dd className="text-2xl font-extrabold tabular-nums">
        {period.active_at_close==null?"Unavailable":number.format(period.active_at_close)}</dd></div>
      {period.alerts!=null?<div><dt className="text-sm font-bold">Operational alerts</dt><dd className="text-2xl font-extrabold tabular-nums">{number.format(period.alerts)}</dd></div>:null}
    </dl>
    <figure>
      <div aria-hidden="true" className="flex h-24 items-end gap-px border-b border-border px-0.5">
        {period.trend.map(row=><div key={row.day} className="flex h-full min-w-0 flex-1 items-end">
          {row.active==null?null:<span className="min-w-0 flex-1 rounded-t-sm bg-gold-deep"
            style={{height:(row.active/max*100)+"%"}} />}
          <span className="min-w-0 flex-1 rounded-t-sm bg-sage-deep" style={{height:(row.registrations/max*100)+"%"}} />
        </div>)}
      </div>
      <figcaption className="mt-2 text-xs text-muted-foreground">Sage bars show daily registrations. Gold bars show recorded active gyms at day close.</figcaption>
    </figure>
    {period.trend.some(row=>row.active===null)?<p className="text-xs text-muted-foreground">Active counts are available from the first recorded status observation.</p>:null}
    <details className="rounded-lg border border-border p-2">
      <summary className="cursor-pointer text-sm font-bold focus-visible:outline-2">View trend data</summary>
      <table className="w-full table-fixed text-xs sm:text-sm">
        <thead><tr><th scope="col" className="py-2 text-left">Date</th><th scope="col" className="text-right">Registered</th><th scope="col" className="text-right">Active</th></tr></thead>
        <tbody>{period.trend.map(row=><tr key={row.day} className="border-t border-border tabular-nums">
          <th scope="row" className="py-1.5 text-left font-medium"><time dateTime={row.day}>{formatMembershipDate(row.day)}</time></th>
          <td className="text-right">{row.registrations}</td><td className="text-right">{row.active??"Unavailable"}</td>
        </tr>)}</tbody>
      </table>
    </details>
    <div><h3 className="text-sm font-extrabold">Recent registrations in period</h3>
      {period.recent.length?<ul className="divide-y divide-border">{period.recent.map(row=><li key={row.id} className="flex flex-wrap justify-between gap-1 py-2 text-sm [overflow-wrap:anywhere]">
        <Link href={"/platform/gyms/"+row.id} className="rounded-sm font-bold underline underline-offset-4 focus-visible:outline-2" prefetch={false}>{row.name}</Link>
        <time dateTime={row.created_at}>{formatMembershipDate(new Date(row.created_at).toISOString().slice(0,10))}</time>
      </li>)}</ul>:<p className="mt-2 text-sm text-muted-foreground">No gyms registered in this period.</p>}
    </div>
  </Card>;
}
