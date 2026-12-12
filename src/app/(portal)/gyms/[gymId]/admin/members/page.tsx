import { Plus, SearchX, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { AddMemberForm } from "@/components/members/add-member-form";
import { DirectoryFiltersForm, DirectoryPagination } from "@/components/members/directory-controls";
import { MembersTable } from "@/components/members/members-table";
import { PrivateMemberSearch } from "@/components/members/private-member-search";
import { OperationHeader } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { readMembersDirectory } from "@/lib/members/directory";
import {
  hasAdvancedDirectoryFilters, memberIntakeHref, membersDirectoryHref,
  membersPageSize,
  parseDirectoryFilters,
  type DirectorySearchParams,
} from "@/lib/members/directory-filters";
import { addMember } from "./actions";
import { findMemberContacts } from "./search-actions";

export const metadata: Metadata = { title: "Members directory", robots: { index: false } };

type Props = {
  params: Promise<{ gymId: string }>;
  searchParams: Promise<DirectorySearchParams>;
};

function DirectoryLoading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
      <p className="mb-4 text-sm text-muted-foreground" role="status">Loading members directory…</p>
      <Skeleton className="mb-5 h-32 w-full rounded-2xl motion-reduce:animate-none" />
      <Card className="space-y-3 rounded-2xl p-5 sm:p-6">
        {[0, 1, 2].map((row) => <Skeleton className="h-12 w-full rounded-lg motion-reduce:animate-none" key={row} />)}
      </Card>
    </main>
  );
}

async function DirectoryContent({ params, searchParams }: Props) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const filters = parseDirectoryFilters(query,true);
  const result = await readMembersDirectory(gymId, filters);
  if (result.kind === "forbidden" || result.kind === "unavailable") {
    return <PortalAccessMessage unavailable={result.kind === "unavailable"} />;
  }

  const gym = result.membership;
  const directoryHref = membersDirectoryHref(gym.gymId, filters);
  const addHref = directoryHref + (directoryHref.includes("?") ? "&" : "?") + "add=1";
  const intakeHref = memberIntakeHref(gym.gymId, filters);
  const adding = query.add === "1";
  const filtered = Boolean(filters.search || filters.status !== "all" || hasAdvancedDirectoryFilters(filters));
  const pageStart = (filters.page - 1) * membersPageSize + 1;
  const firstPage = membersDirectoryHref(gym.gymId, { ...filters, page: 1 });

  return (
    <PortalShell gymId={gym.gymId} backHref={gymPortalHref(gym.gymId, "gym_admin")} backLabel="Gym Admin" operational>
      <OperationHeader compact={adding} gym={gym.gymName} title="Members directory" emblem={<UsersRound />}
        detail="Find member records and manage walk-ins."
        actions={!adding ? <>
          {localOnboardingOrigins() ? <Button asChild variant="secondary"><Link href={gymPortalHref(gym.gymId, "gym_admin") + "/invitations"} prefetch={false}>Member invitations</Link></Button> : null}
          <Button asChild size="lg" variant="secondary"><Link href={intakeHref} prefetch={false}><Plus aria-hidden="true" />Add member</Link></Button>
        </> : undefined} />
        {adding ? (
          <OperationReveal className="mt-5" delay={0.055}>
          <Card className="scroll-mt-4 rounded-2xl border-gold/40 p-4 sm:p-6" id="add-member" tabIndex={-1}>
            <AddMemberForm action={addMember.bind(null, gym.gymId)} directoryHref={directoryHref}
              gymId={gym.gymId} key={addHref} permalink={addHref} />
          </Card>
          </OperationReveal>
        ) : null}
        <OperationReveal className="mt-5" delay={0.11}>
        <Card className="rounded-2xl">
          <div className="rounded-t-2xl border-b border-border/80 bg-[#fbfaf4] p-4 sm:px-6 sm:py-5">
            <DirectoryFiltersForm filters={filters} gymId={gym.gymId} options={"options" in result ? result.options : undefined} />
            {"options" in result && result.options?.supportsContact ? <div className="mt-3">
              <PrivateMemberSearch gymId={gym.gymId} filters={filters} permalink={directoryHref}
                action={findMemberContacts.bind(null,gym.gymId,filters,false)} />
            </div> : null}
            {result.kind === "ready" && result.profileAccessPending ? (
              <p className="mt-3 text-sm text-muted-foreground">Member profile access is pending for this environment.</p>
            ) : null}
          </div>
          {result.kind === "invalid-filters" ? (
            <div className="m-4 space-y-3 rounded-lg border border-border p-4" role="alert">
              <p>{result.reason === "timezone" ? "Set the gym timezone to use these filters."
                : result.reason === "selection" ? "Choose an available plan or trainer in this gym."
                : "Check the selected filters and use a start date on or before the end date."}</p>
              <Button asChild variant="secondary"><Link href={membersDirectoryHref(gym.gymId)} prefetch={false}>Clear filters</Link></Button>
            </div>
          ) : result.kind === "load-failed" ? (
            <div className="m-4 rounded-lg border border-danger/20 bg-danger-soft/50 p-4 sm:m-6" role="alert">
              <h2 className="text-base font-semibold text-foreground">
                {result.grantMissing ? "Directory data access is pending" : "Members could not be loaded"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {result.grantMissing ? "Member reads are still being configured for this environment." : "Try loading the directory again."}
              </p>
              <Button asChild className="mt-3" size="sm" variant="secondary"><a href={directoryHref}>Retry</a></Button>
            </div>
          ) : result.members.length ? (
            <>
              <OperationReveal key={directoryHref}>
                <MembersTable filters={filters} gymId={gym.gymId} members={result.members} />
              </OperationReveal>
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 sm:px-6">
                <p className="text-sm tabular-nums text-muted-foreground">Showing {pageStart}–{pageStart + result.members.length - 1}</p>
                <DirectoryPagination filters={filters} gymId={gym.gymId} hasNext={result.hasNext} />
              </footer>
            </>
          ) : (
            <div className="p-4 sm:p-6">
              <EmptyState
                action={filters.page > 1 ? (
                  <Button asChild variant="secondary">
                    <Link href={firstPage} prefetch={false}>Go to first page</Link>
                  </Button>
                ) : !adding && !filtered ? <Button asChild><Link href={intakeHref} prefetch={false}>Add member</Link></Button> : undefined}
                className="rounded-xl bg-background/35"
                description={filters.page > 1 ? "Return to the first page to see the current results."
                  : filtered ? "Try a different search or filter." : "Members will appear here as they’re added to this gym."}
                icon={filtered ? <SearchX aria-hidden="true" className="size-5" /> : <UsersRound aria-hidden="true" className="size-5" />}
                title={filters.page > 1 ? "No members on this page" : filtered ? "No matching members" : "No members yet"}
              />
            </div>
          )}
        </Card>
        </OperationReveal>
    </PortalShell>
  );
}

export default function MembersPage(props: Props) {
  return (
    <Suspense fallback={<DirectoryLoading />}>
      <DirectoryContent {...props} />
    </Suspense>
  );
}
