import { PencilLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { EditMemberForm } from "@/components/members/edit-member-form";
import { MembershipTimeline, MembershipTimelineLoading } from "@/components/memberships/membership-timeline";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { memberProfileHref, membersDirectoryHref, parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { readMemberProfile } from "@/lib/members/profile";
import { membershipHistoryPage } from "@/lib/memberships/read";

import { editMemberName } from "./actions";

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
  const filters = parseDirectoryFilters(query);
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
      <PortalShell backHref={backHref} backLabel="Back to Members">
        <Card className="mt-6 p-5 sm:p-6">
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

  return (
    <PortalShell backHref={backHref} backLabel="Back to Members">
      <header className="mt-6 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <p className="type-label break-words text-sage-deep">{gym.gymName}</p>
          <h1 className="mt-2 type-section-title text-foreground [overflow-wrap:anywhere]">{member.full_name}</h1>
        </div>
        {active && !editing ? (
          <Button asChild><Link href={editHref + "#edit-member"} prefetch={false}><PencilLine aria-hidden="true" />Edit full name</Link></Button>
        ) : null}
      </header>
      <Card className="mt-6 p-5 sm:p-6">
        <section aria-labelledby="member-details">
          <h2 className="type-section-title text-foreground" id="member-details">Member details</h2>
          <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-5 text-sm min-[420px]:grid-cols-2">
            <div>
              <dt className="font-semibold text-muted-foreground">Member number</dt>
              <dd className="mt-1 font-semibold tabular-nums text-foreground [overflow-wrap:anywhere]">{member.member_number}</dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">Status</dt>
              <dd className="mt-1"><Badge variant={active ? "sage" : "neutral"}>{active ? "Active" : "Archived"}</Badge></dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">Created</dt>
              <dd className="mt-1 tabular-nums text-foreground"><MemberTimestamp value={member.created_at} /></dd>
            </div>
            <div>
              <dt className="font-semibold text-muted-foreground">Last updated</dt>
              <dd className="mt-1 tabular-nums text-foreground"><MemberTimestamp value={member.updated_at} /></dd>
            </div>
          </dl>
          {!active ? <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">Archived members are read-only.</p> : null}
        </section>
      </Card>
      {editing ? (
        <Card className="mt-6 scroll-mt-4 p-5 sm:p-6" id="edit-member" tabIndex={-1}>
          <EditMemberForm action={editMemberName.bind(null, gym.gymId, member.id)} currentName={member.full_name}
            key={editHref} permalink={editHref} profileHref={profileHref} />
        </Card>
      ) : null}
      <Suspense fallback={<MembershipTimelineLoading />}>
        <MembershipTimeline profile={result} profileHref={profileHref} editing={query.membership === "manage"}
          page={membershipHistoryPage(query.membershipPage)} />
      </Suspense>
    </PortalShell>
  );
}

export default function MemberProfilePage(props: Props) {
  return <Suspense fallback={<ProfileLoading />}><ProfileContent {...props} /></Suspense>;
}
