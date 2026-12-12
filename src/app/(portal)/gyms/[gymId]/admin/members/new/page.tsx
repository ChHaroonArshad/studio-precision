import { UserRoundPlus } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { AddMemberForm } from "@/components/members/add-member-form";
import { OperationHeader } from "@/components/operations/page-header";
import { OperationReveal } from "@/components/operations/reveal";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card } from "@/components/ui/card";
import { requireGymRole } from "@/lib/auth/gym-access";
import { memberIntakeHref, membersDirectoryHref, parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { intakeMember } from "../actions";

export const metadata: Metadata = { title: "Add member", robots: { index: false } };

type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<DirectorySearchParams> };

async function IntakeContent({ params, searchParams }: Props) {
  await connection();
  const [{ gymId }, query] = await Promise.all([params, searchParams]);
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;

  const gym = access.membership;
  const filters = parseDirectoryFilters(query,true);
  const directory = membersDirectoryHref(gym.gymId, filters);
  const permalink = memberIntakeHref(gym.gymId, filters);
  return <PortalShell backHref={directory} backLabel="Back to Members" operational gymId={gym.gymId}>
    <OperationHeader compact gym={gym.gymName} title="Add member" emblem={<UserRoundPlus />}
      detail="Create a walk-in record. You can assign a membership from the member’s profile after saving." />
    {/* MOTION: Reveal the intake panel using the shared reduced-motion behavior. */}
    <OperationReveal className="mt-5 max-w-3xl">
      <Card className="rounded-2xl p-4 sm:p-6">
        <AddMemberForm action={intakeMember.bind(null, gym.gymId)} directoryHref={directory}
          gymId={gym.gymId} intakeFilters={filters} permalink={permalink} />
      </Card>
    </OperationReveal>
  </PortalShell>;
}

export default function MemberIntakePage(props: Props) {
  return <Suspense fallback={<main className="p-6" aria-busy="true"><p role="status">Loading member intake…</p></main>}>
    <IntakeContent {...props} />
  </Suspense>;
}
