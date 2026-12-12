import { ArrowUpRight, ReceiptText } from "lucide-react";
import Link from "next/link";

import { PanelHeading } from "@/components/operations/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { billingPageSize,ledgerEntryLabel,paymentMethodName,paymentReceiptHref,receiptLabel,type LedgerFilters } from "@/lib/billing/model";
import { readAdminPaymentHistory } from "@/lib/billing/read";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { formatReportMoney,reportsHref } from "@/lib/reports/model";

export async function ReportReconciliation({supabase,gymId,from,to,search,page,filters}:{
  supabase:AuthenticatedUser["supabase"];gymId:string;from:string;to:string;search:string;page:number;filters:LedgerFilters;
}) {
  const data=await readAdminPaymentHistory(supabase,gymId,search,from,to,page,filters);
  const params={view:"ledger",from,to,q:search,...filters};
  const pageHref=(target:number)=>reportsHref(gymId,{...params,page:target>1?target:undefined});
  return <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
    <PanelHeading title="Payment reconciliation" detail="Review recorded payments, refunds, and linked reversals for this period." icon={<ReceiptText aria-hidden="true" />} />
    {data.kind!=="ready"?<p role="status" className="rounded-lg bg-background/70 p-3 text-sm text-muted-foreground">Payment history is unavailable for this period.</p>:
      !data.data.entries.length?<p className="rounded-lg bg-background/70 p-3 text-sm text-muted-foreground">No payment entries match these filters.</p>:<>
        <ul className="divide-y divide-border border-y border-border">{data.data.entries.slice(0,billingPageSize).map(entry=><li key={entry.id}
          className="grid min-w-0 grid-cols-1 items-center gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="min-w-0">
            <p className="font-bold [overflow-wrap:anywhere]">{receiptLabel(entry.receipt_number)} · {entry.full_name}</p>
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{entry.member_number} · {entry.plan_name} · <time dateTime={entry.recorded_on}>{formatMembershipDate(entry.recorded_on)}</time></p>
            {entry.reference?<p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">Reference {entry.reference}</p>:null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="rounded-full" variant={entry.reversal_of||entry.status==="reversed"||entry.status==="partially_reversed"?"gold":"sage"}>
              {entry.reversal_of||entry.status==="reversed"||entry.status==="partially_reversed"?ledgerEntryLabel(entry):paymentMethodName(entry.method)}</Badge>
            <strong className="text-sm tabular-nums">{formatReportMoney((entry.reversal_of?"-":"")+entry.amount_minor,entry.currency,entry.currency_minor_digits)}</strong>
          </div>
          <Button size="sm" variant="secondary" className="w-fit" asChild><Link prefetch={false}
            href={paymentReceiptHref(gymId,"gym_admin",entry.id,{...params,page,source:"reconciliation"})}>Open receipt<ArrowUpRight aria-hidden="true" /></Link></Button>
        </li>)}</ul>
        {page>1||data.data.entries.length>billingPageSize?<nav className="flex flex-wrap items-center gap-3" aria-label="Reconciliation pages">
          {page>1?<Button variant="secondary" asChild><Link prefetch={false} href={pageHref(page-1)}>Previous</Link></Button>:null}
          <span className="text-sm font-semibold">Page {page}</span>
          {page<101&&data.data.entries.length>billingPageSize?<Button variant="secondary" asChild><Link prefetch={false} href={pageHref(page+1)}>Next</Link></Button>:null}
        </nav>:null}
      </>}
  </Card>;
}
