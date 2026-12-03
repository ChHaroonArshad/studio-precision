import { randomUUID } from "node:crypto";
import { Clock3, ListOrdered, UsersRound } from "lucide-react";
import { classAction } from "@/app/(portal)/gyms/[gymId]/[portal]/classes/actions";
import { PanelHeading } from "@/components/operations/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { sessionDate, sessionTime, type ClassSession, type WaitlistSummary } from "@/lib/classes/model";
import { ClassForm } from "./class-form";

const labels = {
  waiting: "Waiting", offered: "Seat offered", accepted: "Accepted", left: "Left waitlist",
  expired: "Offer expired", ineligible: "Eligibility changed", class_changed: "Session changed",
};

export function WaitlistMember({ gym, session, row, full }: {
  gym: string; session: ClassSession; row: WaitlistSummary; full: boolean;
}) {
  const state = row.mine?.state;
  const active = state === "waiting" || state === "offered";
  const action = (operation: "join" | "leave" | "accept") => classAction.bind(null, gym, "member", {
    kind: "waitlist", id: session.id, revision: session.revision,
    entry: operation === "join" ? null : row.mine?.id ?? null,
    request: randomUUID(), operation,
  });
  if (!full && !active) return null;
  return <div className="space-y-3 rounded-xl border border-border bg-background/70 p-3">
    <div className="flex flex-wrap items-center gap-2">
      <ListOrdered aria-hidden="true" className="size-4 shrink-0 text-sage-deep" />
      <p className="text-sm font-bold text-sage-deep">{state ? labels[state] : "Class waitlist"}</p>
      {state === "waiting" && row.mine?.position != null
        ? <Badge variant="sage" className="rounded-full">Position {row.mine.position}</Badge> : null}
    </div>
    {state === "offered" && row.mine?.deadline ? <>
      <p className="flex gap-2 text-sm text-muted-foreground"><Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>Accept by <time className="font-semibold text-foreground" dateTime={row.mine.deadline}>
          {sessionDate(row.mine.deadline, session.timezone)}, {sessionTime(row.mine.deadline, session.timezone)}
        </time> in {session.timezone}.</span>
      </p>
      <ClassForm label="Accept the seat" action={action("accept")} />
    </> : <p className="text-sm text-muted-foreground">
      {state === "waiting" ? "When a seat opens, offers go to eligible members in the order they joined."
        : "Join the waitlist to be considered for the next available seat."}
    </p>}
    {active
      ? <ClassForm label="Leave the waitlist" action={action("leave")} />
      : <ClassForm label="Join the waitlist" action={action("join")} />}
  </div>;
}

export function WaitlistRoster({ row, admin, timezone }: { row: WaitlistSummary; admin: boolean; timezone: string }) {
  return <Card className="min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
    <PanelHeading title="Waitlist" icon={<UsersRound aria-hidden="true" />} detail="Queue status for this class." />
    <dl className="grid grid-cols-2 gap-3">
      <div className="rounded-xl bg-sage-soft p-3"><dt className="text-sm text-sage-deep">Waiting</dt><dd className="text-2xl font-bold tabular-nums">{row.waiting}</dd></div>
      <div className="rounded-xl bg-surface-muted p-3"><dt className="text-sm text-foreground">Offers holding seats</dt><dd className="text-2xl font-bold tabular-nums">{row.held}</dd></div>
    </dl>
    {admin && (row.roster.length ? <ul className="divide-y divide-border">{row.roster.map(entry =>
      <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div className="min-w-0">
          <p className="break-words font-bold">{entry.full_name}</p>
          <p className="break-words text-xs text-muted-foreground">{entry.member_number} · Joined {sessionDate(entry.joined_at, timezone)}</p>
          {entry.state === "offered" && entry.deadline && <p className="text-xs text-muted-foreground">Deadline {sessionTime(entry.deadline, timezone)}</p>}
        </div>
        <Badge className="rounded-full" variant={entry.state === "waiting" || entry.state === "offered" ? "sage" : "neutral"}>{labels[entry.state]}</Badge>
      </li>)}</ul> : <p className="rounded-lg border border-dashed border-border-strong p-3 text-sm text-muted-foreground">No waitlist entries for this class.</p>)}
  </Card>;
}
