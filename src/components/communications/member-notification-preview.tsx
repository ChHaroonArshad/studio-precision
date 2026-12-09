import Link from "next/link";
import { ArrowRight, Bell } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";

import { Card } from "@/components/ui/card";
import { announcementBoard } from "@/lib/communications/announcements";
import { communicationTemplates, inboxResponse } from "@/lib/communications/model";

export async function MemberNotificationPreview({ gymId, href, supabase }: {
  gymId: string;
  href: string;
  supabase: SupabaseClient;
}) {
  const [{ data,error }, announcement] = await Promise.all([
    supabase.rpc("communication_inbox",{ p_gym:gymId,p_role:"member",p_offset:0 }),
    supabase.rpc("announcement_board",{ p_gym:gymId,p_role:"member",p_search:"",p_status:"published",p_page:1 }),
  ]);
  const parsed = !error && inboxResponse.safeParse(data);
  const notices = announcement.error ? undefined : announcementBoard.safeParse(announcement.data).data?.items;

  return (
    <section id="notifications" aria-labelledby="member-notifications-heading" className="scroll-mt-24" tabIndex={-1}>
      <Card className="space-y-3 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md bg-sage-soft text-sage-deep">
              <Bell aria-hidden="true" className="size-4" />
            </span>
            <h2 id="member-notifications-heading" className="text-lg font-extrabold tracking-tight">Recent notifications</h2>
          </div>
          {parsed && parsed.success && parsed.data.unread > 0 ? (
            <span className="rounded-full bg-gold-soft px-2.5 py-1 text-xs font-bold text-gold-deep" aria-label={`${parsed.data.unread} unread notifications`}>
              {parsed.data.unread} unread
            </span>
          ) : null}
        </div>
        <div className="rounded-lg border border-border bg-surface px-3 py-2.5">
          <h3 className="text-sm font-bold">Latest announcements</h3>
          {!notices ? <p className="mt-1 text-sm text-muted-foreground">Announcements are temporarily unavailable.</p> :
            notices.length ? <ul className="mt-1 divide-y divide-border">
              {notices.slice(0,2).map(item=><li key={item.id} className="py-1.5 text-sm font-semibold [overflow-wrap:anywhere]">{item.title}</li>)}
            </ul> : <p className="mt-1 text-sm text-muted-foreground">No current announcements.</p>}
          <Link href={href+"/announcements"} prefetch={false} className="inline-flex min-h-9 items-center rounded-sm text-sm font-bold text-sage-deep underline underline-offset-4 focus-visible:outline-2">View announcements</Link>
        </div>
        {error || !parsed || !parsed.success ? (
          <p role="status" className="text-sm text-muted-foreground">Notifications are temporarily unavailable.</p>
        ) : parsed.data.items.length ? (
          <ul className="divide-y divide-border">
            {parsed.data.items.slice(0, 3).map((item) => (
              <li key={item.id} className="flex items-start gap-2 py-2.5">
                <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${item.read ? "bg-border" : "bg-sage-deep"}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{communicationTemplates[item.kind].title}</p>
                  <p className="text-xs text-muted-foreground">{communicationTemplates[item.kind].text}</p>
                </div>
                <time dateTime={item.created_at} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: parsed.data.timezone ?? "UTC" }).format(new Date(item.created_at))}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">You’re all caught up. New gym updates will appear here.</p>
        )}
        <Link className="inline-flex min-h-10 items-center gap-2 text-sm font-bold text-sage-deep underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
          href={`${href}/notifications`} prefetch={false}>
          Open notification inbox <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </Card>
    </section>
  );
}
