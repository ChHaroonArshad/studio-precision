import { Megaphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { Suspense } from "react";

import { AnnouncementConfirmation, AnnouncementForm, AnnouncementGroupForm } from "@/components/communications/announcement-form";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { gymPortalHref, roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { announcementBoard, announcementGroups, announcementStatus } from "@/lib/communications/announcements";
import { calendarDateInZone, formatMembershipDate } from "@/lib/memberships/dates";
import { readAssignmentPlanOptions } from "@/lib/memberships/read";
import { platformFieldClass } from "@/lib/platform/model";

import { changeAnnouncement,saveAnnouncementGroup } from "./actions";

export const metadata: Metadata = { title: "Announcements", robots: { index: false } };
type Props = {
  params: Promise<{ gymId: string; portal: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function Content({ params, searchParams }: Props) {
  await connection();
  const [{ gymId, portal }, query] = await Promise.all([params, searchParams]);
  const role = roleForPortal(portal);
  if (role !== "gym_admin" && role !== "member") notFound();
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const gym = access.membership.gymId;
  const workspace = gymPortalHref(gym, role);
  const path = workspace + "/announcements";
  const admin = role === "gym_admin";
  const status = admin ? announcementStatus.safeParse(query.status).data ?? "all" : "published";
  const search = typeof query.q === "string" ? Array.from(query.q.replaceAll("\0", "").trim()).slice(0, 100).join("") : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,2}$/.test(query.page) ? Math.min(101, Number(query.page)) : 1;
  const [board, plans, groupResult] = await Promise.all([
    access.supabase.rpc("announcement_board", { p_gym: gym, p_role: role, p_search: search, p_status: status, p_page: page }),
    admin ? readAssignmentPlanOptions(access.supabase, gym) : null,
    admin ? access.supabase.rpc("announcement_groups",{p_gym:gym,p_group:null}) : null,
  ]);
  const result = board.error ? undefined : announcementBoard.safeParse(board.data).data;
  const groups=groupResult&&!groupResult.error ? announcementGroups.safeParse(groupResult.data).data : undefined;
  const today = result?.timezone ? calendarDateInZone(result.timezone) : null;
  const pageHref = (next: number) => path + "?" + new URLSearchParams({ q: search, status, page: String(next) });

  return <PortalShell gymId={gym} backHref={workspace} backLabel="Back to workspace" operational>
    <OperationHeader compact gym={access.membership.gymName} title="Announcements" emblem={<Megaphone />}
      detail={admin ? "Plan and publish in-app notices for eligible gym members." : "Read current notices from your gym."}
      actions={<Button variant="secondary" asChild><Link href={workspace+"/notifications"} prefetch={false}>Notifications</Link></Button>} />
    {!result ? <Card className="mt-5 p-4"><p role="status">Announcements could not be loaded. Try again shortly.</p></Card> :
      <div className="mt-5 space-y-4">
        {admin && <Card className="p-4 sm:p-5">
          {today ? <details>
            <summary className="cursor-pointer rounded-sm font-bold text-sage-deep focus-visible:outline-2">Create announcement</summary>
            <p className="mt-2 text-sm text-muted-foreground">Dates use {result.timezone}. Publication begins at local midnight or immediately if the start date has arrived. Expiry starts at local midnight on the selected date.</p>
            <AnnouncementForm action={changeAnnouncement.bind(null, gym, randomUUID(), "create", null)} today={today} plans={plans}
              groups={groups?.map(({id,name})=>({id,name}))} />
          </details> : <p role="status">Set the gym timezone before editing drafts.</p>}
        </Card>}
        {admin && groups ? <Card className="p-4 sm:p-5"><details>
          <summary className="cursor-pointer rounded-sm font-bold text-sage-deep focus-visible:outline-2">Saved audience groups</summary>
          <p className="mt-2 text-sm text-muted-foreground">Use groups to prepare selected-member drafts. Publishing still checks consent and current eligibility.</p>
          {groups.map(group=><details className="mt-3 rounded-lg border border-border p-3" key={group.id}>
            <summary className="cursor-pointer text-sm font-semibold">{group.name} · {group.numbers.length} members</summary>
            <AnnouncementGroupForm group={group} action={saveAnnouncementGroup.bind(null,gym,group.id,group.revision)} />
          </details>)}
          <div className="mt-4 border-t border-border pt-3"><p className="font-semibold">New audience group</p>
            <AnnouncementGroupForm action={saveAnnouncementGroup.bind(null,gym,randomUUID(),null)} />
          </div>
        </details></Card> : null}
        <Card className="p-4">
          <form action={path} className="flex flex-wrap items-end gap-3">
            <label className="grid min-w-0 flex-1 basis-48 gap-1 text-sm font-bold">Search titles<input type="search" maxLength={100} name="q" defaultValue={search} className={platformFieldClass} /></label>
            {admin && <label className="grid min-w-32 gap-1 text-sm font-bold">Status<select name="status" defaultValue={status} className={platformFieldClass}>
              <option value="all">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option>
            </select></label>}
            <Button variant="secondary" type="submit">Apply filters</Button>
            {search || (admin && status !== "all") ? <Button variant="ghost" asChild><Link href={path} prefetch={false}>Clear filters</Link></Button> : null}
          </form>
        </Card>
        {result.items.length ? <ul aria-label="Announcements" className="grid gap-3">{result.items.slice(0,12).map(row => {
          const visibleStatus = row.status === "published" && today && row.publish_on > today ? "scheduled"
            : row.status === "published" && today && row.expires_on <= today ? "expired" : row.status;
          return <li key={row.id}><Card className="min-w-0 space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold [overflow-wrap:anywhere]">{row.title}</h2>
              {admin && <Badge className="capitalize" variant={visibleStatus === "published" ? "sage" : "neutral"}>{visibleStatus}</Badge>}
            </div>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed">{row.message}</p>
            <p className="text-xs text-muted-foreground">
              Publication <time dateTime={row.publish_on}>{formatMembershipDate(row.publish_on)}</time>
              {" · "}Expires <time dateTime={row.expires_on}>{formatMembershipDate(row.expires_on)}</time> · {row.timezone}
            </p>
            {admin && row.published_at && <p className="text-xs text-muted-foreground">
              Confirmed <time dateTime={row.published_at}>{new Date(row.published_at).toLocaleString("en", { timeZone: row.timezone })}</time> · {row.recipient_count} recipients
            </p>}
            {admin && row.archived_at && <p className="text-xs text-muted-foreground">Archived <time dateTime={row.archived_at}>{new Date(row.archived_at).toLocaleString("en", { timeZone: row.timezone })}</time></p>}
            {admin && row.revision !== null && row.status !== "archived" && <div className="grid gap-3 sm:grid-cols-2">
              {row.status === "draft" && today && <details className="sm:col-span-2"><summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2">Edit draft</summary>
                <AnnouncementForm key={row.revision} row={row} today={today} plans={plans} groups={groups?.map(({id,name})=>({id,name}))}
                  action={changeAnnouncement.bind(null, gym, row.id, "edit", row.revision)} />
              </details>}
              {row.status === "draft" && <details><summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2">Review publication</summary>
                <AnnouncementConfirmation action={changeAnnouncement.bind(null, gym, row.id, "publish", row.revision)} label="Publish"
                  detail="Publication saves the current audience and locks the message. Scheduled notices appear on the selected date." />
              </details>}
              <details><summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2">Review archive</summary>
                <AnnouncementConfirmation action={changeAnnouncement.bind(null, gym, row.id, "archive", row.revision)} label="Archive"
                  detail="Archive hides this notice from members and preserves publication history." />
              </details>
            </div>}
          </Card></li>;
        })}</ul> : <Card className="p-4"><p role="status">No announcements match these filters.</p></Card>}
        {(page > 1 || result.items.length > 12) && <nav className="flex flex-wrap items-center gap-3" aria-label="Announcement pages">
          {page > 1 && <Button variant="secondary" asChild><Link href={pageHref(page-1)} prefetch={false}>Previous</Link></Button>}
          <span className="text-sm">Page {page}</span>
          {page < 101 && result.items.length > 12 && <Button variant="secondary" asChild><Link href={pageHref(page+1)} prefetch={false}>Next</Link></Button>}
        </nav>}
      </div>}
  </PortalShell>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<p role="status" className="p-5 text-sm">Loading announcements…</p>}><Content {...props} /></Suspense>;
}
