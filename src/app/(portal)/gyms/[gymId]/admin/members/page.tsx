import { Plus, SearchX, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { AddMemberForm } from "@/components/members/add-member-form";
import { DirectoryFiltersForm, DirectoryPagination } from "@/components/members/directory-controls";
import { MembersTable } from "@/components/members/members-table";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Reveal } from "@/components/ui/reveal";
import { Skeleton } from "@/components/ui/skeleton";
import { gymPortalHref } from "@/config/portals";
import { readMembersDirectory } from "@/lib/members/directory";
import {
  membersDirectoryHref,
  membersPageSize,
  parseDirectoryFilters,
  type DirectorySearchParams,
} from "@/lib/members/directory-filters";
import { addMember } from "./actions";

export const metadata: Metadata = { title: "Members directory", robots: { index: false } };

type Props = {
  params: Promise<{ gymId: string }>;
  searchParams: Promise<DirectorySearchParams>;
};

function DirectoryLoading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
      <p className="mb-4 text-sm text-muted-foreground" role="status">Loading members directory…</p>
      <Card className="space-y-4 p-5 sm:p-6">
        <Skeleton className="h-8 w-2/5 motion-reduce:animate-none" />
        <Skeleton className="h-11 w-full motion-reduce:animate-none" />
        <Skeleton className="h-24 w-full motion-reduce:animate-none" />
      </Card>
    </main>
  );
}

async function DirectoryContent({ params, searchParams }: Props) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const filters = parseDirectoryFilters(query);
  const result = await readMembersDirectory(gymId, filters);
  if (result.kind === "forbidden" || result.kind === "unavailable") {
    return <PortalAccessMessage unavailable={result.kind === "unavailable"} />;
  }

  const gym = result.membership;
  const directoryHref = membersDirectoryHref(gym.gymId, filters);
  const addHref = directoryHref + (directoryHref.includes("?") ? "&" : "?") + "add=1";
  const adding = query.add === "1";
  const filtered = Boolean(filters.search || filters.status !== "all");
  const pageStart = (filters.page - 1) * membersPageSize + 1;
  const firstPage = membersDirectoryHref(gym.gymId, { ...filters, page: 1 });

  return (
    <PortalShell backHref={gymPortalHref(gym.gymId, "gym_admin")} backLabel="Gym Admin">
      <Reveal className="mt-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
          <div className="min-w-0">
            <p className="type-label break-words text-sage-deep">{gym.gymName}</p>
            <h1 className="mt-2 type-section-title text-foreground">Members directory</h1>
          </div>
          {!adding ? (
            <Button asChild><Link href={addHref + "#add-member"} prefetch={false}><Plus aria-hidden="true" />Add member</Link></Button>
          ) : null}
        </header>
        {adding ? (
          <Card className="mt-6 scroll-mt-4 p-4 sm:p-6" id="add-member" tabIndex={-1}>
            <AddMemberForm action={addMember.bind(null, gym.gymId)} directoryHref={directoryHref}
              gymId={gym.gymId} key={addHref} permalink={addHref} />
          </Card>
        ) : null}
        <Card className="mt-6">
          <div className="p-4 sm:p-6">
            <DirectoryFiltersForm filters={filters} gymId={gym.gymId} />
            {result.kind === "ready" && result.profileAccessPending ? (
              <p className="mt-3 text-sm text-muted-foreground">Member profile access is pending for this environment.</p>
            ) : null}
          </div>
          {result.kind === "load-failed" ? (
            <div className="mx-4 mb-4 rounded-md border border-border bg-background/60 p-4 sm:mx-6 sm:mb-6" role="alert">
              <h2 className="text-base font-semibold text-foreground">
                {result.grantMissing ? "Directory data access is pending" : "Members could not be loaded"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {result.grantMissing ? "Member reads are still being configured for this environment." : "Try loading the directory again."}
              </p>
              <form action={membersDirectoryHref(gym.gymId)} className="mt-3" method="get">
                <input name="q" type="hidden" value={filters.search} />
                <input name="status" type="hidden" value={filters.status} />
                <input name="page" type="hidden" value={filters.page} />
                <Button size="sm" type="submit" variant="secondary">Retry</Button>
              </form>
            </div>
          ) : result.members.length ? (
            <>
              <MembersTable filters={filters} gymId={gym.gymId} members={result.members} />
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 sm:px-6">
                <p className="text-sm tabular-nums text-muted-foreground">Showing {pageStart}–{pageStart + result.members.length - 1}</p>
                <DirectoryPagination filters={filters} gymId={gym.gymId} hasNext={result.hasNext} />
              </footer>
            </>
          ) : (
            <div className="px-4 pb-4 sm:px-6 sm:pb-6">
              <EmptyState
                action={filters.page > 1 ? (
                  <Button asChild variant="secondary">
                    <Link href={firstPage} prefetch={false}>Go to first page</Link>
                  </Button>
                ) : undefined}
                className="rounded-md"
                description={filters.page > 1 ? "Return to the first page to see the current results."
                  : filtered ? "Try a different search or status." : "Members will appear here as they’re added to this gym."}
                icon={filtered ? <SearchX aria-hidden="true" className="size-5" /> : <UsersRound aria-hidden="true" className="size-5" />}
                title={filters.page > 1 ? "No members on this page" : filtered ? "No matching members" : "No members yet"}
              />
            </div>
          )}
        </Card>
      </Reveal>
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
