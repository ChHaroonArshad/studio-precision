import { Fingerprint, PencilLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { ArchiveMemberForm } from "@/components/members/archive-member-form";
import { EditMemberForm } from "@/components/members/edit-member-form";
import { MemberContactPanel } from "@/components/members/member-contact-panel";
import { memberInitials, MemberStatus } from "@/components/members/member-identity";
import { AdminMemberActivity, AdminMemberAttendance, AdminMemberPayments, AdminMemberWorkouts } from "@/components/members/member-records";
import { MembershipTimeline, MembershipTimelineLoading } from "@/components/memberships/membership-timeline";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { TrainerAssignmentLoading, TrainerAssignmentPanel } from "@/components/trainers/assignment-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { memberProfileHref, membersDirectoryHref, parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { readMemberProfile } from "@/lib/members/profile";
import { membershipHistoryPage } from "@/lib/memberships/read";

import { editMemberContact, editMemberName } from "./actions";
import { archiveMember } from "./archive-actions";

export const metadata: Metadata = { title: "Member profile", robots: { index: false } };

type Props = {
  params: Promise<{ gymId: string; memberId: string }>;
  searchParams: Promise<DirectorySearchParams>;
};

const utcFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function MemberTimestamp({ value }: { value: string }) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return <time dateTime={date.toISOString()}>{utcFormatter.format(date)} UTC</time>;
}

async function ArchiveDetails({profile}:{profile:Extract<Awaited<ReturnType<typeof readMemberProfile>>,{ kind:"ready" }>}) {
  const {data,error}=await profile.supabase.rpc("member_archive_details",{p_gym:profile.membership.gymId,p_member:profile.member.id});
  if (error || !data) return null;
  const event=z.object({reason:z.string(),archived_at:z.iso.datetime({offset:true})}).safeParse(data);
  return event.success ? <dl className="mt-4 space-y-2 text-sm [overflow-wrap:anywhere]">
    <div><dt className="font-semibold">Archived</dt><dd><MemberTimestamp value={event.data.archived_at} /></dd></div>
    <div><dt className="font-semibold">Archive reason</dt><dd>{event.data.reason}</dd></div>
  </dl> : null;
}

function ProfileLoading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
      <p className="mb-4 text-sm text-muted-foreground" role="status">Loading member profile…</p>
      <Card className="space-y-4 p-5 sm:p-6">
        <Skeleton className="h-8 w-2/5 motion-reduce:animate-none" />
        <Skeleton className="h-24 w-full motion-reduce:animate-none" />
      </Card>
    </main>
  );
}

async function ProfileContent({ params, searchParams }: Props) {
  await connection();
  const [{ gymId, memberId }, query] = await Promise.all([params, searchParams]);
  const filters = parseDirectoryFilters(query,true);
  const result = await readMemberProfile(gymId, memberId);
  if (result.kind === "forbidden" || result.kind === "unavailable") {
    return <PortalAccessMessage unavailable={result.kind === "unavailable"} />;
  }

  const gym = result.membership;
  const backHref = membersDirectoryHref(gym.gymId, filters);
  if (result.kind === "missing" || result.kind === "load-failed") {
    const missing = result.kind === "missing";
    const pending = !missing && result.grantMissing;
    return (
      <PortalShell gymId={gym.gymId} backHref={backHref} backLabel="Back to Members" operational>
        <Card className="mt-6 rounded-2xl p-5 sm:p-6">
          <h1 className="type-section-title text-foreground">
            {missing ? "Member not found" : pending ? "Member profile access is pending" : "Member profile could not be loaded"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {missing ? "Return to the directory to find a member of this gym."
              : pending ? "Profile reads are still being configured for this environment." : "Try loading the profile again."}
          </p>
          {!missing ? (
            <Button asChild className="mt-4" variant="secondary">
              <Link href={memberProfileHref(gym.gymId, memberId, filters)} prefetch={false}>Retry</Link>
            </Button>
          ) : null}
        </Card>
      </PortalShell>
    );
  }

  const { member } = result;
  const active = member.status === "active";
  const editing = active && query.edit === "1";
  const profileHref = memberProfileHref(gym.gymId, member.id, filters);
  const editHref = profileHref + (profileHref.includes("?") ? "&" : "?") + "edit=1";
  const sections = ["overview","attendance","payments","workouts","activity"] as const;
  const section = sections.find(value => value === query.section) ?? "overview";
  const recordProps = { supabase:result.supabase, gymId:gym.gymId, memberId:member.id, memberNumber:member.member_number, profileHref, query };

  return (
    <PortalShell gymId={gym.gymId} backHref={backHref} backLabel="Back to Members" operational>
      <OperationHeader compact={editing || query.membership === "manage"} gym={gym.gymName} title={member.full_name}
        emblem={<span className="text-lg font-extrabold sm:text-xl">{memberInitials(member.full_name)}</span>}
        detail={<span className="flex flex-wrap items-center gap-2.5"><span className="type-number [overflow-wrap:anywhere]">{member.member_number}</span><MemberStatus active={active} /></span>}
        actions={active && !editing ? <>
          {localOnboardingOrigins() ? <Button asChild variant="secondary"><Link href={`/gyms/${gym.gymId}/admin/invitations?member=${member.id}`} prefetch={false}>Invite this member</Link></Button> : null}
          <Button asChild variant="secondary"><Link href={editHref + "#edit-member"} prefetch={false}><PencilLine aria-hidden="true" />Edit full name</Link></Button>
        </> : undefined} />
      <nav aria-label="Member profile sections" className="mt-4 flex flex-wrap gap-2">
        {sections.map(value => <Button asChild key={value} variant={section===value ? "primary" : "secondary"}>
          <Link prefetch={false} aria-current={section===value ? "page" : undefined}
            href={value==="overview" ? profileHref : profileHref+(profileHref.includes("?") ? "&" : "?")+"section="+value}
            className="capitalize">{value}</Link>
        </Button>)}
      </nav>
      {section !== "overview" ? <Suspense fallback={<p role="status" className="mt-5">Loading member history…</p>}>
        {section === "attendance" ? <AdminMemberAttendance {...recordProps} /> :
          section === "payments" ? <AdminMemberPayments {...recordProps} /> :
          section === "workouts" ? <AdminMemberWorkouts {...recordProps} /> : <AdminMemberActivity {...recordProps} />}
      </Suspense> : <>
      {editing ? (
        <OperationReveal className="mt-5" delay={0.055}>
          <Card className="scroll-mt-4 rounded-2xl border-gold/40 p-4 sm:p-6" id="edit-member" tabIndex={-1}>
            <EditMemberForm action={editMemberName.bind(null, gym.gymId, member.id)} currentName={member.full_name}
              key={editHref} permalink={editHref} profileHref={profileHref} />
          </Card>
        </OperationReveal>
      ) : null}
      <div className="mt-5 grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
      <OperationReveal delay={0.055}>
      <Card className="rounded-2xl p-4 sm:p-6">
        <section aria-labelledby="member-details">
          <PanelHeading title="Member details" id="member-details" icon={<Fingerprint aria-hidden="true" />} />
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm xl:grid-cols-1">
            <div>
              <dt className="font-semibold text-muted-foreground">Created</dt>
              <dd className="mt-1 tabular-nums text-foreground"><MemberTimestamp value={member.created_at} /></dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">Last updated</dt>
              <dd className="mt-1 tabular-nums text-foreground"><MemberTimestamp value={member.updated_at} /></dd>
            </div>
          </dl>
          {active ? <ArchiveMemberForm action={archiveMember.bind(null,gym.gymId,member.id,member.updated_at)} permalink={profileHref} /> : <>
            <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">Archived members are read-only.</p>
            <Suspense fallback={null}><ArchiveDetails profile={result} /></Suspense>
          </>}
        </section>
      </Card>
      </OperationReveal>
      <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading contact details…</p>}>
        <MemberContactPanel supabase={result.supabase} gymId={gym.gymId} memberId={member.id}
          editor={active ? { action: editMemberContact.bind(null, gym.gymId, member.id, member.updated_at), permalink: profileHref } : undefined} />
      </Suspense>
      <Suspense fallback={<TrainerAssignmentLoading />}>
        <TrainerAssignmentPanel supabase={result.supabase} gymId={gym.gymId} memberId={member.id}
          active={active} profileHref={profileHref} />
      </Suspense>
      </div>
      <Suspense fallback={<MembershipTimelineLoading />}>
        <MembershipTimeline profile={result} profileHref={profileHref} editing={query.membership === "manage"}
          page={membershipHistoryPage(query.membershipPage)} />
      </Suspense>
      </div>
      </>}
    </PortalShell>
  );
}

export default function MemberProfilePage(props: Props) {
  return <Suspense fallback={<ProfileLoading />}><ProfileContent {...props} /></Suspense>;
}
