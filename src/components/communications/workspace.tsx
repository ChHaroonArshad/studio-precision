import { ArrowUpRight, Bell, CalendarClock, History, Mail, MessageSquare, ShieldCheck, Smartphone } from "lucide-react";
import Link from "next/link";

import { communicationAction } from "@/app/(portal)/gyms/[gymId]/[portal]/notifications/actions";
import { CommunicationForm } from "@/components/communications/form";
import { InboxRefresh } from "@/components/communications/inbox-refresh";
import { PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { GymRole } from "@/config/portals";
import {
  channelLabels, communicationCategories, communicationChannels, communicationTemplates, notificationPageSize,
  type DeliveryData, type InboxData,
} from "@/lib/communications/model";

const categoryLabels = { service: "Service updates", transactional: "Transactions", marketing: "Promotions" };
const channelIcons = { in_app: Bell, email: Mail, sms: Smartphone, whatsapp: MessageSquare };
const destinationLabels = { "": "Open workspace", "/classes": "View classes", "/workouts": "View workouts", "/billing": "View billing",
  "/leads?view=followups&stage=due": "Open due follow-ups", "/announcements": "Read announcements", "/membership": "View membership" };
const timezoneFormat = (timezone: string | null) => new Intl.DateTimeFormat("en", {
  dateStyle: "medium", timeStyle: "short", timeZone: timezone ?? "UTC",
});
const dayFormat = new Intl.DateTimeFormat("en", { dateStyle: "full", timeZone: "UTC" });
const inputClass = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#8d7e6b] bg-surface-raised p-2.5 outline-offset-2";
const panelClass = "min-w-0 rounded-2xl border-border p-4 sm:p-5";
const reasonLabel: Record<string, string> = {
  consent_withdrawn: "Consent withdrawn", ineligible: "Recipient or event no longer eligible",
  receipt_unconfirmed: "Receipt unconfirmed", attempt_limit: "Attempt limit reached", accepted: "Provider accepted",
  timeout: "Provider timeout", retryable: "Temporary provider failure", rate_limited: "Provider rate limit",
  rejected: "Provider rejected", invalid_recipient: "Invalid recipient", permanent: "Permanent failure", invalid_template: "Invalid WhatsApp template",
};
const stateLabel: Record<string, string> = {
  queued: "Queued", leased: "Processing", accepted: "Accepted", delivered: "Delivered", failed: "Failed", cancelled: "Cancelled",
  claimed: "Attempt started", resent: "Resend queued",
};

type Scope = { gym: string; role: GymRole };
type View = "inbox" | "preferences" | "delivery";

function Inbox({ gym, role, href, inbox, streamHref }: Scope & { href: string; inbox: InboxData; streamHref?: string }) {
  const dates = new Map<string, InboxData["items"]>();
  for (const item of inbox.items.slice(0, notificationPageSize)) {
    const group = dates.get(item.day) ?? [];
    group.push(item);
    dates.set(item.day, group);
  }
  return <div className="space-y-5">
    <InboxRefresh streamHref={streamHref} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <PanelHeading title="Inbox" detail={inbox.unread ? `${inbox.unread} unread` : "You're caught up."} icon={<Bell aria-hidden="true" />} />
      <CommunicationForm label="Mark all as read" canSubmit={inbox.unread > 0} action={communicationAction.bind(null, gym, role, { kind: "mark", id: null })} />
    </div>
    {!dates.size ? <Card className={panelClass}><p className="text-sm text-muted-foreground">No notifications on this page.</p></Card> : null}
    {[...dates].map(([day, items]) => <section className="space-y-2" key={day}>
      <h3 className="text-sm font-bold text-sage-deep"><time dateTime={day}>{dayFormat.format(new Date(day + "T00:00:00Z"))}</time></h3>
      <ul className="grid gap-2.5">{items.map((item, index) => {
        const template = communicationTemplates[item.kind];
        return <li key={item.id} className="min-w-0">
          {/* // MOTION: Reveal each dated update once using the shared reduced-motion-aware entrance. */}
          <OperationReveal delay={Math.min(index, 4) * 0.05}>
            <Card className={panelClass + (item.read ? "" : " border-l-4 border-l-sage-deep")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-muted-foreground">{categoryLabels[item.category]}</p>
                  <h4 className="mt-1 text-lg font-bold text-foreground">{template.title}</h4>
                </div>
                {!item.read ? <Badge variant="sage">Unread</Badge> : <span className="text-xs font-semibold text-muted-foreground">Read</span>}
              </div>
              <p className="my-2 text-sm leading-relaxed text-muted-foreground">{template.text}</p>
              <div className="flex flex-wrap items-start gap-2">
                <Button asChild variant="ghost"><Link prefetch={false} href={href + template.destination}>
                  {destinationLabels[template.destination]} <ArrowUpRight aria-hidden="true" />
                </Link></Button>
                <CommunicationForm label="Mark as read" canSubmit={!item.read} action={communicationAction.bind(null, gym, role, { kind: "mark", id: item.id })} />
              </div>
            </Card>
          </OperationReveal>
        </li>;
      })}</ul>
    </section>)}
  </div>;
}

function Preferences({ gym, role, inbox }: Scope & { inbox: InboxData }) {
  return <section className="space-y-4">
    <PanelHeading title="Communication preferences" detail="Choose how this gym can contact you. Email, SMS, and WhatsApp delivery are preview-only." icon={<ShieldCheck aria-hidden="true" />} />
    <div className="grid gap-4 md:grid-cols-2">
      {communicationChannels.map(channel => {
        const verified = channel === "in_app" || inbox.verified[channel];
        const Icon = channelIcons[channel];
        return <Card key={channel} className={panelClass + " space-y-3"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2.5 font-bold"><Icon aria-hidden="true" className="size-4 text-sage-deep" />{channelLabels[channel]}</h3>
            {channel !== "in_app" ? <Badge variant={verified ? "sage" : "neutral"}>{verified ? "Verified contact" : "Verification required"}</Badge> : null}
          </div>
          {!verified ? <p className="text-sm text-muted-foreground">Verify the contact on your account before enabling this channel.</p> : null}
          {communicationCategories.map(category => {
            const preference = inbox.preferences.find(p => p.channel === channel && p.category === category);
            const enabled = preference?.enabled ?? (channel === "in_app" && category !== "marketing");
            return <div key={category} className="grid items-start gap-2 border-t border-border pt-3 sm:grid-cols-[1fr_auto]">
              <div>
                <p className="text-sm font-bold">{categoryLabels[category]}</p>
                <p className="text-xs text-muted-foreground">{enabled ? "Enabled" : "Off"}</p>
                {preference ? <time dateTime={preference.updated_at} className="block text-xs text-muted-foreground">
                  Updated {timezoneFormat(inbox.timezone).format(new Date(preference.updated_at))}
                </time> : null}
              </div>
              {verified || enabled ? <CommunicationForm label={`${enabled ? "Turn off" : "Enable"} ${channelLabels[channel]} ${categoryLabels[category].toLowerCase()}`}
                action={communicationAction.bind(null, gym, role, { kind: "consent", channel, category, enabled: !enabled })} /> : null}
            </div>;
          })}
        </Card>;
      })}
    </div>
    <p className="text-sm text-muted-foreground">Password recovery and account security messages are managed separately.</p>
  </section>;
}

function Delivery({ gym, role, delivery, failed, base }: Scope & { delivery: DeliveryData; failed: boolean; base: string }) {
  const { rules, timezone, usage, counts, history } = delivery;
  const format = timezoneFormat(timezone);
  return <div className="space-y-5">
    <PanelHeading title="Communication delivery" detail="External delivery in this workspace uses synthetic fixtures." icon={<History aria-hidden="true" />} />
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {Object.entries(counts).map(([state, value]) => <Card className={panelClass} key={state}>
        <dt className="text-sm font-bold text-muted-foreground">{stateLabel[state]}</dt><dd className="mt-1 text-2xl font-extrabold tabular-nums">{value}</dd>
      </Card>)}
    </dl>
    <div className="grid items-start gap-4 lg:grid-cols-[1.15fr_1fr]">
      <Card className={panelClass + " space-y-4"}>
        <h3 className="flex items-center gap-2 font-bold"><CalendarClock aria-hidden="true" className="size-4 text-sage-deep" />Reminder schedule</h3>
        <p className="text-sm text-muted-foreground">{timezone ? `Gym timezone · ${timezone}` : "Configure your gym timezone to process reminders."}</p>
        <CommunicationForm primary label="Save reminder rules" action={communicationAction.bind(null, gym, role, { kind: "rules" })}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Membership lead days <input className={inputClass} name="membership_days"
              defaultValue={rules.membership_days.join(", ")} maxLength={42} aria-describedby="reminder-ranges" /></label>
            <label className="text-sm font-semibold">Class lead minutes <input className={inputClass} name="class_minutes"
              defaultValue={rules.class_minutes.join(", ")} maxLength={42} aria-describedby="reminder-ranges" /></label>
          </div>
          <p id="reminder-ranges" className="text-xs text-muted-foreground">Use comma-separated values. Membership lead days are 0–30, with 0 for expiry day. Class lead minutes are 15–2,880.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Quiet hours begin <input className={inputClass} name="quiet_start" type="time" defaultValue={rules.quiet_start.slice(0, 5)} required /></label>
            <label className="text-sm font-semibold">Quiet hours end <input className={inputClass} name="quiet_end" type="time" defaultValue={rules.quiet_end.slice(0, 5)} required /></label>
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input name="billing_reminders" type="checkbox" defaultChecked={rules.billing_reminders} className="size-4 accent-sage-deep" />
            Remind members about recognized balances
          </label>
        </CommunicationForm>
      </Card>
      <Card className={panelClass + " space-y-3"}>
        <h3 className="font-bold">Channels and usage</h3>
        <ul className="divide-y divide-border">
          <li className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>In-app</span><Badge variant="sage">Available</Badge></li>
          {usage.map(channel => <li key={channel.channel} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
            <div><p className="font-semibold">{channelLabels[channel.channel]}</p><p className="text-xs text-muted-foreground tabular-nums">{channel.used} / 60 attempts today (UTC)</p></div>
            <Badge variant="neutral">{channel.enabled ? "Simulator configured" : "Disabled"}</Badge>
          </li>)}
        </ul>
        <p className="text-xs text-muted-foreground">Up to 6 attempts per minute for each external channel.</p>
      </Card>
    </div>
    <Card className={panelClass}>
      <h3 className="font-bold">Template previews</h3>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {Object.entries(communicationTemplates).map(([key, template]) => <li key={key}>
          <details className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <summary className="cursor-pointer font-semibold">{template.title}</summary><p className="mt-2 text-muted-foreground">{template.text}</p>
          </details>
        </li>)}
      </ul>
    </Card>
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">Delivery history</h3>
        <Button asChild variant="secondary"><Link href={base + (failed ? "?view=delivery" : "?view=delivery&state=failed")} prefetch={false}>
          {failed ? "Show all deliveries" : "Review failed deliveries"}
        </Link></Button>
      </div>
      {history.length ? <ul className="space-y-2">
        {history.slice(0, notificationPageSize).map(row => <li key={row.id}>
          <Card className={panelClass + " space-y-2"}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-bold">{communicationTemplates[row.kind].title}</h4>
                <p className="text-xs text-muted-foreground">{channelLabels[row.channel]} · <time dateTime={row.updated_at}>{format.format(new Date(row.updated_at))}</time></p>
              </div>
              <Badge variant={row.state === "delivered" ? "sage" : row.state === "failed" ? "gold" : "neutral"}>{stateLabel[row.state]}</Badge>
            </div>
            {row.reason && reasonLabel[row.reason] ? <p className="text-sm text-muted-foreground">{reasonLabel[row.reason]}</p> : null}
            <details className="text-sm">
              <summary className="cursor-pointer w-fit font-semibold">Delivery activity</summary>
              <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                {row.audit.map(entry => <li key={entry.id}><time dateTime={entry.recorded_at}>{format.format(new Date(entry.recorded_at))}</time>
                  {" · "}{stateLabel[entry.activity]}{entry.reason ? " · " + reasonLabel[entry.reason] : ""}</li>)}
              </ul>
            </details>
            {row.state === "failed" && row.channel !== "in_app" && row.generation === 0 && row.reason &&
              ["rejected", "invalid_recipient", "permanent", "invalid_template"].includes(row.reason) ?
              <CommunicationForm label="Resend to original recipient" action={communicationAction.bind(null, gym, role, { kind: "resend", id: row.id })} /> : null}
          </Card>
        </li>)}
      </ul> : <Card className={panelClass}><p className="text-sm text-muted-foreground">No matching deliveries.</p></Card>}
    </section>
  </div>;
}

export function CommunicationWorkspace({ gym, role, href, view, page, failed, inbox, delivery, streamHref }: Scope & {
  href: string; view: View; page: number; failed: boolean; inbox: InboxData; delivery: DeliveryData | null; streamHref?: string;
}) {
  const base = href + "/notifications";
  const tabs = [{ name: "Inbox", view: "inbox" }, { name: "Preferences", view: "preferences" },
    ...(role === "gym_admin" ? [{ name: "Delivery workspace", view: "delivery" }] : [])];
  const rows = view === "inbox" ? inbox.items.length : delivery?.history.length ?? 0;
  const pageLink = (number: number) => base + `?view=${view}&page=${number}` + (view === "delivery" && failed ? "&state=failed" : "");
  return <div className="mt-5 space-y-5">
    <nav aria-label="Communication views" className="flex flex-wrap gap-2">
      {tabs.map(tab => <Button key={tab.view} variant={tab.view === view ? "primary" : "secondary"} asChild>
        <Link href={base + "?view=" + tab.view} prefetch={false} aria-current={tab.view === view ? "page" : undefined}>{tab.name}
          {tab.view === "inbox" && inbox.unread > 0 ? <> <span aria-label={`${inbox.unread} unread`} className="tabular-nums">({inbox.unread})</span></> : null}
        </Link>
      </Button>)}
    </nav>
    {view === "delivery" && delivery ? <Delivery gym={gym} role={role} delivery={delivery} failed={failed} base={base} />
      : view === "preferences" ? <Preferences gym={gym} role={role} inbox={inbox} />
      : <Inbox gym={gym} role={role} inbox={inbox} href={href} streamHref={streamHref} />}
    {view !== "preferences" && (page > 1 || rows > notificationPageSize) ? <nav className="flex flex-wrap items-center gap-2" aria-label="Notification pages">
      {page > 1 ? <Button asChild variant="secondary"><Link href={pageLink(page - 1)} prefetch={false}>Previous</Link></Button> : null}
      <span className="text-sm font-semibold">Page {page}</span>
      {page < 201 && rows > notificationPageSize ? <Button asChild variant="secondary"><Link href={pageLink(page + 1)} prefetch={false}>Next</Link></Button> : null}
    </nav> : null}
  </div>;
}
