import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarDays, ClipboardList, LockKeyhole, Settings2, UsersRound } from "lucide-react";

import { AuthLoading } from "@/components/auth/auth-loading";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { gymPortals, roleForPortal, type GymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { membersDirectoryHref } from "@/lib/members/directory-filters";

export const metadata: Metadata = { title: "Studio workspace", robots: { index: false } };

type PortalProps = {
  params: Promise<{ gymId: string; portal: string }>;
};

const roleIcons = { gym_admin: Settings2, trainer: CalendarDays, member: ClipboardList } satisfies Record<GymRole, typeof Settings2>;

async function PortalContent({ params }: PortalProps) {
  await connection();
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role) notFound();
  const access = await requireGymRole(gymId, role);

  if (access.kind !== "authorized") {
    return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  }

  const copy = gymPortals[access.membership.role];
  const Icon = roleIcons[access.membership.role];
  return (
    <PortalShell>
      <section aria-labelledby="role-heading" className="mt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="type-label break-words text-sage-deep">{access.membership.gymName}</p>
            <h1 className="mt-2 type-section-title text-foreground" id="role-heading">{copy.title}</h1>
          </div>
          {role === "gym_admin" ? (
            <Button asChild variant="secondary">
              <Link href={membersDirectoryHref(access.membership.gymId)} prefetch={false}>
                <UsersRound aria-hidden="true" />
                Members directory
              </Link>
            </Button>
          ) : null}
        </div>
        <Card className="mt-6">
          <CardContent>
            <EmptyState
              className="rounded-md"
              description={copy.description}
              icon={<Icon aria-hidden="true" className="size-5" />}
              title={copy.emptyTitle}
            />
          </CardContent>
        </Card>
      </section>
    </PortalShell>
  );
}

export default function GymPortalPage(props: PortalProps) {
  return (
    <Suspense fallback={
      <main className="mx-auto flex max-w-5xl items-center gap-2 px-5 py-8 sm:px-8">
        <LockKeyhole aria-hidden="true" className="size-4 text-sage-deep" />
        <AuthLoading />
      </main>
    }>
      <PortalContent {...props} />
    </Suspense>
  );
}
