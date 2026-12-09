import { CalendarDays, CreditCard } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { PanelHeading } from "@/components/operations/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { sessionDate, sessionTime } from "@/lib/classes/model";
import { formatPlanPrice } from "@/lib/membership-plans/catalogue";

type Props = { gymId: string; href: string; supabase: AuthenticatedUser["supabase"] };
const scheduleShape = z.object({
  linked: z.boolean(), trainer: z.object({name: z.string().nullable()}).nullable(),
  bookings: z.array(z.object({id:z.uuid(),title:z.string(),instructor:z.string(),
    starts_at:z.iso.datetime({offset:true}),timezone:z.string()})).max(3),
});
const balancesShape = z.array(z.object({currency:z.string().regex(/^[A-Z]{3}$/),
  digits:z.number().int().min(0).max(3),outstanding:z.string().regex(/^[1-9]\d{0,29}$/)}));

async function read<T>(supabase: Props["supabase"], name: string, gymId: string, shape: z.ZodType<T>) {
  try {
    const { data, error } = await supabase.rpc(name,{ p_gym:gymId },{ get:true });
    return error ? undefined : shape.safeParse(data).data;
  } catch {
    return undefined;
  }
}

export function MemberSummaryLoading({ id, label }: { id: string; label: string }) {
  return <Card id={id} aria-busy="true" role="status" className="space-y-2 p-4">
    <p className="text-sm text-muted-foreground">Loading {label}…</p>
    <Skeleton className="h-16 motion-reduce:animate-none" />
  </Card>;
}

export async function MemberScheduleSummary({ gymId, href, supabase }: Props) {
  const data=await read(supabase,"member_workspace_schedule",gymId,scheduleShape);
  return <section id="sessions" aria-labelledby="classes-title" className="scroll-mt-24" tabIndex={-1}>
    <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
      <PanelHeading id="classes-title" title="Training & bookings" icon={<CalendarDays aria-hidden="true" />} />
      {!data ? <p role="status" className="text-sm text-muted-foreground">Trainer and booking details could not be loaded.</p> :
        <>
          <div className="space-y-1 rounded-lg bg-sage-soft/45 px-3 py-2.5">
            <h3 className="text-xs font-bold text-muted-foreground">Assigned trainer</h3>
            <p className="text-sm font-bold [overflow-wrap:anywhere]">{data.trainer?.name || (data.trainer ? "Studio trainer" : "No trainer assigned")}</p>
            {data.trainer ? <Link href={href+"/workouts"} prefetch={false} className="inline-flex min-h-8 items-center rounded-sm text-sm font-semibold underline underline-offset-4 focus-visible:outline-2">View your training plan</Link> : null}
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-bold">Upcoming bookings</h3>
            {data.bookings.length ? <ul className="divide-y divide-border rounded-lg border border-border">
              {data.bookings.map(row=><li key={row.id} className="space-y-0.5 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
                <p className="font-bold">{row.title}</p>
                <p className="text-muted-foreground"><time dateTime={row.starts_at}>{sessionDate(row.starts_at,row.timezone)} · {sessionTime(row.starts_at,row.timezone)}</time></p>
                <p className="text-xs text-muted-foreground">{row.instructor} · {row.timezone}</p>
              </li>)}
            </ul> : <p className="text-sm text-muted-foreground">{data.linked ? "No upcoming bookings." : "Ask gym staff to link your account to see your bookings."}</p>}
          </div>
        </>}
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="secondary"><Link prefetch={false} href={href+"/classes?view=mine"}>My bookings</Link></Button>
        <Button asChild size="sm" variant="ghost"><Link prefetch={false} href={href+"/classes"}>Browse classes</Link></Button>
      </div>
    </Card>
  </section>;
}

export async function MemberBalanceSummary({ gymId,href,supabase }: Props) {
  const balances=await read(supabase,"member_workspace_balance",gymId,balancesShape);
  return <section id="payments" aria-labelledby="billing-title" className="scroll-mt-24" tabIndex={-1}>
    <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
      <PanelHeading id="billing-title" title="Billing" icon={<CreditCard aria-hidden="true" />} />
      {!balances ? <p role="status" className="text-sm text-muted-foreground">Balance could not be loaded here.</p> :
        balances.length ? <dl className="space-y-2">
          {balances.map(row=><div key={row.currency+"-"+row.digits}>
            <dt className="text-xs font-semibold text-muted-foreground">Outstanding · {row.currency}</dt>
            <dd className="font-bold tabular-nums [overflow-wrap:anywhere]">{formatPlanPrice(row.outstanding,row.currency,row.digits)}</dd>
          </div>)}
        </dl> : <p className="text-sm text-muted-foreground">No outstanding balance on recorded obligations.</p>}
      <Button asChild size="sm" variant="secondary"><Link prefetch={false} href={href+"/billing"}>My billing</Link></Button>
    </Card>
  </section>;
}
