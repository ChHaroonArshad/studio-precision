import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { billingHref,billingPageSize,ledgerEntryLabel,paymentMethodName,receiptLabel } from "@/lib/billing/model";
import { readAdminTermAllocations } from "@/lib/billing/read";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";
import { formatMembershipDate } from "@/lib/memberships/dates";
import type { AuthenticatedUser } from "@/lib/auth/require-user";

export async function TermAllocations({supabase,gym,termId,href,page}: {
  supabase:AuthenticatedUser["supabase"]; gym:string; termId:string; href:string; page:number;
}) {
  const result=await readAdminTermAllocations(supabase,gym,termId,page);
  const entries=result.kind==="ready"?result.data.slice(0,billingPageSize):[];
  const pageLink=(value:number)=>href+(href.includes("?")?"&":"?")+"allocationsPage="+value+"#allocations";
  return <Card id="allocations" className="mt-4 min-w-0 scroll-mt-24 space-y-3 p-4 sm:p-5">
    <h2 className="text-lg font-extrabold">Payment allocations and adjustments</h2>
    {result.kind!=="ready" ? <p className="text-sm" role="status">Allocations could not be loaded.</p> :
      entries.length ? <ul className="divide-y divide-border">
        {entries.map(entry=><li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
          <div className="min-w-0 space-y-1">
            <Link className="inline-flex min-h-10 items-center rounded-sm font-bold underline underline-offset-4 focus-visible:outline-2"
              href={billingHref(gym,"gym_admin")+"/"+entry.id} prefetch={false}>Receipt {receiptLabel(entry.receipt_number)}</Link>
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              <time dateTime={entry.recorded_on}>{formatMembershipDate(entry.recorded_on)}</time> · {paymentMethodName(entry.method)}
              {entry.reference ? <> · {entry.reference}</> : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold tabular-nums">{entry.reversal_of?"−":""}{formatPlanPrice(entry.amount_minor,entry.currency,entry.currency_minor_digits)}</span>
            <Badge variant={entry.reversal_of||entry.reversed_by||entry.status==="partially_reversed"?"gold":"sage"}>
              {entry.reversed_by?"Reversed":entry.reversal_of||entry.status==="partially_reversed"?ledgerEntryLabel(entry):"Recorded"}
            </Badge>
          </div>
        </li>)}
      </ul> : <p className="text-sm text-muted-foreground">{page===1?"No payment entries are allocated to this term.":"No more allocations on this page."}</p>}
    {result.kind==="ready" && (page>1 || result.data.length>billingPageSize) ? <nav aria-label="Payment allocation pages" className="flex flex-wrap items-center gap-2">
      {page>1 ? <Button asChild variant="secondary" size="sm"><Link href={pageLink(page-1)} prefetch={false}>Newer allocations</Link></Button> : null}
      {page<10000 && result.data.length>billingPageSize ? <Button asChild variant="secondary" size="sm"><Link href={pageLink(page+1)} prefetch={false}>Older allocations</Link></Button> : null}
    </nav> : null}
  </Card>;
}
