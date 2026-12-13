import { ArrowDownRight, ArrowUpRight, CalendarDays, ClipboardList, Dumbbell, Search, UserRoundCheck, UserRoundCog, UsersRound } from "lucide-react";
import Link from "next/link";
import { CoachingPanel } from "@/components/coaching/coaching-panel";

import { memberInitials, MemberStatus } from "@/components/members/member-identity";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalShell } from "@/components/portal/portal-shell";
import { WorkspaceLink } from "@/components/portal/workspace-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";
import type { AuthenticatedUser } from "@/lib/auth/require-user";
import { classesHref } from "@/lib/classes/model";
import { memberProfileHref, membersDirectoryHref } from "@/lib/members/directory-filters";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { studioMotion } from "@/lib/motion";
import { readTrainerAssignments, readTrainerRoster, type TrainerAssignmentRow } from "@/lib/trainers/read";
import { trainerDetailsHref, trainerLabel, trainerListingHref, trainerMemberHref, trainerPageSize, trainerRosterHref } from "@/lib/trainers/routes";
import { workoutsHref } from "@/lib/workouts/model";
import { TrainerBrief } from "./trainer-brief";
import { TrainerWorkload } from "./trainer-workload";
import { TrainerProfessionalProfile } from "./trainer-profile";
import { readTrainerSpecialties } from "@/lib/trainers/profile";

type GymContext = { membership: GymMembership; supabase: AuthenticatedUser["supabase"] };
const timestamp = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const number = new Intl.NumberFormat("en");

function AssignmentDate({ value }: { value: string }) {
  return <time dateTime={value} className="font-bold tabular-nums text-foreground">{timestamp.format(new Date(value))} UTC</time>;
}

function TrainerStatus({ status }: { status: "active" | "revoked" }) {
  return <Badge className="rounded-full px-2.5" variant={status === "active" ? "sage" : "gold"}>{status === "active" ? "Active" : "Revoked"}</Badge>;
}

export function TrainerPageLoading() {
  return <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-8" aria-busy="true">
    <p className="text-sm font-bold text-muted-foreground" role="status">Loading trainer workspace…</p>
    <Skeleton className="h-28 rounded-2xl motion-reduce:animate-none" />
    <div className="grid gap-4 sm:grid-cols-2">
      <Skeleton className="h-32 rounded-2xl motion-reduce:animate-none" />
      <Skeleton className="h-32 rounded-2xl motion-reduce:animate-none" />
    </div>
  </main>;
}

function TrainerNotice({ title, message, retry }: { title: string; message: string; retry?: string }) {
  return <Card className="mt-5 space-y-4 rounded-2xl p-4 sm:p-6">
    <EmptyState className="rounded-xl bg-background/60" title={title} description={message} icon={<UserRoundCheck aria-hidden="true" className="size-5" />} />
    {retry ? <Button asChild variant="secondary"><Link href={retry} prefetch={false}>Retry</Link></Button> : null}
  </Card>;
}

function ReadFailure({ kind, retry }: { kind: "pending" | "unavailable"; retry: string }) {
  return <TrainerNotice title={kind === "pending" ? "Trainer assignments awaiting activation" : "Trainer information could not be loaded"}
    message={kind === "pending" ? "Trainer assignments will be available once the database migration is applied to this environment." : "Try loading this page again."}
    retry={kind === "unavailable" ? retry : undefined} />;
}

function ListNavigation({ page, hasNext, href }: { page: number; hasNext: boolean; href: (page: number) => string }) {
  if (page === 1 && !hasNext) return null;
  return <nav aria-label="Trainer listing pages" className="mt-4 flex flex-wrap items-center justify-between gap-2">
    {page > 1 ? <Button asChild variant="secondary"><Link href={href(page - 1)} prefetch={false}>Previous</Link></Button> : null}
    <span className="text-sm font-bold text-muted-foreground tabular-nums">Page {page}</span>
    {hasNext ? <Button asChild variant="secondary"><Link href={href(page + 1)} prefetch={false}>Next</Link></Button> : null}
  </nav>;
}

function AssignmentCards({ rows, gymId, admin }: { rows: TrainerAssignmentRow[]; gymId: string; admin?: boolean }) {
  return <ul className="grid gap-3 sm:grid-cols-2">
    {rows.slice(0, trainerPageSize).map((row, index) => (
      <li key={row.assignment_id} className="min-w-0">
        {/* // MOTION: Reveal the first cards in a short sequence. The shared reveal respects reduced motion. */}
        <OperationReveal className="h-full" delay={Math.min(index, 4) * studioMotion.stagger}>
          <Card className="h-full min-w-0 rounded-2xl p-4 sm:p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-sage-soft text-sm font-extrabold text-sage-deep">{memberInitials(row.full_name)}</span>
              <div className="min-w-0 flex-1">
                <h3 className="font-extrabold text-foreground [overflow-wrap:anywhere]">{row.full_name}</h3>
                <p className="mt-0.5 text-sm text-muted-foreground tabular-nums [overflow-wrap:anywhere]">{row.member_number}</p>
              </div>
              {admin && row.member_status === "archived" ? <MemberStatus active={false} /> : null}
            </div>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-border pt-3">
              <p className="text-xs leading-relaxed text-muted-foreground">{row.ended_at ? "Ended" : "Assigned"}<br /><AssignmentDate value={row.ended_at ?? row.assigned_at} /></p>
              <Button asChild size="sm" variant="secondary"><Link href={admin ? memberProfileHref(gymId, row.member_id) + "#primary-trainer-panel" : trainerMemberHref(gymId, row.member_id)}
                aria-label={(admin ? "Manage trainer for " : "View details for ") + row.full_name} prefetch={false}>
                {admin ? "Manage trainer" : "View details"}<ArrowUpRight aria-hidden="true" />
              </Link></Button>
            </div>
          </Card>
        </OperationReveal>
      </li>
    ))}
  </ul>;
}

export async function TrainerRoster({ membership, supabase, page }: GymContext & { page: number }) {
  const { gymId, gymName } = membership;
  const path = trainerRosterHref(gymId);
  const result = await readTrainerRoster(supabase, gymId, { offset: (page - 1) * trainerPageSize });
  const specialties = result.kind === "ready"
    ? await readTrainerSpecialties(supabase,gymId,result.rows.slice(0,trainerPageSize).map(row=>row.trainer_id)) : new Map<string,string>();
  return <PortalShell backHref={gymPortalHref(gymId, "gym_admin")} backLabel="Gym Admin" operational gymId={gymId}>
    <OperationHeader gym={gymName} title="Trainers" detail="Review trainer access and manage member assignments." emblem={<UserRoundCog />}
      actions={localOnboardingOrigins() ? <Button asChild variant="secondary"><Link href={gymPortalHref(gymId, "gym_admin") + "/invitations?role=trainer"} prefetch={false}>Invite trainer</Link></Button> : undefined} />
    {result.kind !== "ready" ? <ReadFailure kind={result.kind} retry={trainerListingHref(path, { page })} /> : (
      <section className="mt-6" aria-labelledby="trainer-roster-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <PanelHeading id="trainer-roster-heading" title="Trainer roster" detail="Select a trainer to see current and ended assignments." icon={<UsersRound aria-hidden="true" />} />
          <Button asChild variant="secondary"><Link href={membersDirectoryHref(gymId)} prefetch={false}>Find a member <ArrowUpRight aria-hidden="true" /></Link></Button>
        </div>
        {result.rows.length ? <ul className="grid gap-3 sm:grid-cols-2">
          {result.rows.slice(0, trainerPageSize).map((row, index) => <li key={row.trainer_id} className="min-w-0">
            {/* // MOTION: Stagger the roster cards slightly and reuse the workspace card hover and press feedback. */}
            <OperationReveal className="h-full" delay={Math.min(index, 4) * studioMotion.stagger}>
              <WorkspaceLink href={trainerDetailsHref(gymId, row.trainer_id)} title={trainerLabel(row.trainer_name, row.trainer_id)}
                description={[`${row.trainer_status === "active" ? "Active" : "Revoked"} · ${number.format(row.member_count)} assigned ${row.member_count === 1 ? "member" : "members"}`,
                  specialties.get(row.trainer_id)].filter(Boolean).join(" · ")}
                gold={row.trainer_status === "revoked"} icon={<UserRoundCheck />} />
            </OperationReveal>
          </li>)}
        </ul> : <TrainerNotice title={page > 1 ? "No trainers on this page" : "No trainers on the roster"}
          message={page > 1 ? "Go back to review earlier results." : "Trainers appear here after their access has been provisioned."} />}
        <ListNavigation page={page} hasNext={result.rows.length > trainerPageSize} href={next => trainerListingHref(path, { page: next })} />
      </section>
    )}
  </PortalShell>;
}

export async function AdminTrainerDetails({ membership, supabase, trainerId, history, page, month }: GymContext & { trainerId: string; history: boolean; page: number; month?: string }) {
  const { gymId, gymName } = membership;
  const base = trainerDetailsHref(gymId, trainerId);
  const roster = await readTrainerRoster(supabase, gymId, { trainerId, limit: 1 });
  const trainer = roster.kind === "ready" ? roster.rows[0] : undefined;
  const assignments = trainer ? await readTrainerAssignments(supabase, gymId, { trainerId, history, page }) : null;
  return <PortalShell backHref={trainerRosterHref(gymId)} backLabel="Back to Trainers" operational gymId={gymId}>
    <OperationHeader gym={gymName} title={trainer ? trainerLabel(trainer.trainer_name, trainer.trainer_id) : "Trainer assignments"} emblem={<UserRoundCheck />}
      detail={trainer ? <span className="flex flex-wrap items-center gap-2.5"><TrainerStatus status={trainer.trainer_status} />
        <span className="tabular-nums">{number.format(trainer.member_count)} assigned {trainer.member_count === 1 ? "member" : "members"}</span></span> : "Review the trainer’s current and ended assignments."} />
    {roster.kind !== "ready" ? <ReadFailure kind={roster.kind} retry={base} /> : !trainer ? <TrainerNotice title="Trainer not found" message="Return to the trainer roster to choose a trainer from this gym." /> : (
      <>
      <TrainerProfessionalProfile supabase={supabase} gymId={gymId} trainerId={trainerId} editable={trainer.trainer_status==="active"} />
      <TrainerWorkload gymId={gymId} trainer={trainer} supabase={supabase} month={month} base={trainerListingHref(base, { history, page })} />
      <section aria-labelledby="trainer-members-heading" className="mt-6" id="trainer-members">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <PanelHeading id="trainer-members-heading" title={history ? "Assignment history" : "Current assignments"} icon={<ClipboardList aria-hidden="true" />} />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary"><Link href={trainerListingHref(base, { history: !history, month }) + "#trainer-members"} prefetch={false}>{history ? "Current assignments" : "View history"}</Link></Button>
            {trainer.trainer_status === "active" ? <Button asChild><Link href={membersDirectoryHref(gymId, { search:"", status:"active", trainer:trainerId, page:1 })} prefetch={false}>Open assigned members <ArrowUpRight aria-hidden="true" /></Link></Button> : null}
          </div>
        </div>
        {!history && trainer.trainer_status === "revoked" ? <p className="mb-4 rounded-xl border border-gold/40 bg-gold-soft/60 p-3 text-sm text-foreground">Revocation ends current assignments. You can review those assignments in history.</p> : null}
        {assignments && (assignments.kind !== "ready" ? <ReadFailure kind={assignments.kind} retry={trainerListingHref(base, { history, page, month })} /> : (
          <>
            {assignments.rows.length ? <AssignmentCards rows={assignments.rows} gymId={gymId} admin /> :
              <TrainerNotice title={history ? "No ended assignments" : "No current assignments"}
                message={page > 1 ? "Go back to review earlier results." : history ? "Ended and replaced assignments appear here." : "Choose a primary trainer from an active member’s profile."} />}
            <ListNavigation page={page} hasNext={assignments.rows.length > trainerPageSize} href={next => trainerListingHref(base, { history, page: next, month }) + "#trainer-members"} />
          </>
        ))}
      </section>
      </>
    )}
  </PortalShell>;
}

export async function TrainerWorkspace({ membership, supabase, firstName, search, page, userId }: GymContext & { firstName?: string; search: string; page: number; userId: string }) {
  const { gymId, gymName } = membership;
  const base = gymPortalHref(gymId, "trainer");
  const [result, summary] = await Promise.all([
    readTrainerAssignments(supabase, gymId, { search, page }),
    search || page > 1 ? readTrainerAssignments(supabase, gymId, { limit: 1 }) : null,
  ]);
  const summaryResult = summary ?? result;
  const total = summaryResult.kind === "ready" ? summaryResult.rows[0]?.total_count ?? 0 : null;
  return <PortalShell operational gymId={gymId}>
    <OperationHeader gym={gymName} title={firstName ? `Good to see you, ${firstName}` : "Welcome back"} headingId="role-heading" emblem={<UserRoundCheck />}
      detail="Trainer workspace · Find the members currently assigned to you."
      actions={<><Button variant="secondary" asChild><Link href={base+"/members"} prefetch={false}><UsersRound aria-hidden="true" />Member roster</Link></Button>
        <Button variant="secondary" asChild><Link href={workoutsHref(gymId,"trainer")} prefetch={false}><Dumbbell aria-hidden="true" />Workouts</Link></Button>
        <Button variant="secondary" asChild><Link href={classesHref(gymId,"trainer")} prefetch={false}><CalendarDays aria-hidden="true" />Class schedule</Link></Button>
        <Button variant="secondary" asChild><Link href={gymPortalHref(gymId, "trainer") + "/notifications"} prefetch={false}>Notifications</Link></Button>
        <Button variant="secondary" asChild><Link href={gymPortalHref(gymId, "trainer") + "/nutrition"} prefetch={false}>Nutrition</Link></Button>
        <Button variant="secondary" asChild><Link href={gymPortalHref(gymId, "trainer") + "/progress"} prefetch={false}>Progress review</Link></Button></>} />
    <TrainerBrief supabase={supabase} gymId={gymId} userId={userId} />
    {result.kind !== "ready" ? <ReadFailure kind={result.kind} retry={trainerListingHref(base, { page, search })} /> : (
      <section className="mt-5" aria-labelledby="assigned-members-heading" id="assigned-members">
        <OperationReveal delay={0.05}>
          <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4 sm:p-6">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gold-soft text-gold-deep"><UsersRound aria-hidden="true" className="size-5" /></span>
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold tracking-tight text-foreground" id="assigned-members-heading">Assigned members</h2>
                {total !== null ? <p className="text-sm font-bold text-sage-deep tabular-nums">{number.format(total)} {total === 1 ? "active assignment" : "active assignments"}</p> : null}
              </div>
            </div>
            <form action={base} method="get" role="search" className="flex w-full min-w-0 flex-wrap items-end gap-2 sm:w-auto">
              <div className="min-w-0 flex-1 max-[360px]:basis-full">
                <label htmlFor="trainer-member-search" className="mb-1.5 block text-sm font-bold text-foreground">Search assigned members</label>
                <input className="h-11 w-full rounded-lg border border-border-strong bg-surface-raised px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep sm:w-56 sm:text-sm"
                  key={search} id="trainer-member-search" name="q" type="search" placeholder="Name or number" maxLength={200} defaultValue={search} />
              </div>
              <Button className="min-h-11" type="submit" variant="secondary"><Search aria-hidden="true" />Search</Button>
              {search ? <Button className="min-h-11" asChild variant="ghost"><Link href={base} prefetch={false}>Clear</Link></Button> : null}
            </form>
          </Card>
        </OperationReveal>
        {result.rows.length ? <AssignmentCards rows={result.rows} gymId={gymId} /> :
          <TrainerNotice title={search ? "No matching assigned members" : page > 1 ? "No members on this page" : "No assigned members yet"}
            message={search ? "Try a different name or member number." : page > 1 ? "Go back to review earlier results." : "Your gym admin can assign active members to you."} />}
        <ListNavigation page={page} hasNext={result.rows.length > trainerPageSize} href={next => trainerListingHref(base, { search, page: next })} />
      </section>
    )}
  </PortalShell>;
}

export async function TrainerMemberDetails({ membership, supabase, memberId, coachingBefore }: GymContext & { memberId: string; coachingBefore?: string }) {
  const { gymId, gymName } = membership;
  const result = await readTrainerAssignments(supabase, gymId, { memberId, limit: 1 });
  const member = result.kind === "ready" ? result.rows[0] : undefined;
  return <PortalShell backHref={gymPortalHref(gymId, "trainer")} backLabel="Back to assigned members" operational gymId={gymId}>
    <OperationHeader gym={gymName} title={member?.full_name ?? "Assigned member"} emblem={member ? <span className="text-base font-extrabold">{memberInitials(member.full_name)}</span> : <UserRoundCheck />}
      detail={member ? <span className="tabular-nums [overflow-wrap:anywhere]">{member.member_number}</span> : "Trainer workspace"}
      actions={member ? <Button variant="secondary" asChild><Link href={workoutsHref(gymId,"trainer",{view:"assignments",member:memberId})} prefetch={false}><Dumbbell aria-hidden="true" />Member workouts</Link></Button> : null} />
    {result.kind !== "ready" ? <ReadFailure kind={result.kind} retry={trainerMemberHref(gymId, memberId)} /> : !member ?
      <TrainerNotice title="Assigned member not found" message="Return to your assigned members to choose a current assignment." /> : (
        <OperationReveal className="mt-5 max-w-xl" delay={0.05}>
          <Card className="space-y-4 rounded-2xl p-4 sm:p-6">
            <PanelHeading title="Training assignment" icon={<ArrowDownRight aria-hidden="true" />} />
            <dl className="grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
              <div><dt className="text-muted-foreground">Status</dt><dd className="mt-1"><Badge variant="sage">Assigned to you</Badge></dd></div>
              <div><dt className="text-muted-foreground">Assigned on</dt><dd className="mt-1"><AssignmentDate value={member.assigned_at} /></dd></div>
            </dl>
          </Card>
        </OperationReveal>
      )}
    {member ? <CoachingPanel context={{ gymId, role: "trainer", memberId }} supabase={supabase}
      historyHref={trainerMemberHref(gymId, memberId)} before={coachingBefore} /> : null}
  </PortalShell>;
}
