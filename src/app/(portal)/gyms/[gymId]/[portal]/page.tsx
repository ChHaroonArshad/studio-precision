import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarDays, ClipboardList, LockKeyhole, Settings2 } from "lucide-react";

import { AuthLoading } from "@/components/auth/auth-loading";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { gymPortals, roleForPortal, type GymRole } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";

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
    const unavailable = access.kind === "unavailable";
    return (
      <PortalShell>
        <section className="mt-6 max-w-xl">
          <h1 className="type-section-title text-foreground">
            {unavailable ? "Workspace access is temporarily unavailable" : "Workspace access denied"}
          </h1>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            {unavailable
              ? "Try again later or contact your studio."
              : "Use a workspace listed in your account or contact your studio if you need access."}
          </p>
        </section>
      </PortalShell>
    );
  }

  const copy = gymPortals[access.membership.role];
  const Icon = roleIcons[access.membership.role];
  return (
    <PortalShell>
      <section aria-labelledby="role-heading" className="mt-6">
        <p className="type-label break-words text-sage-deep">{access.membership.gymName}</p>
        <h1 className="mt-2 type-section-title text-foreground" id="role-heading">{copy.title}</h1>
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
