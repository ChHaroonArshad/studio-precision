import { randomUUID } from "node:crypto";
import { Mail } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { TenantInvitationForm } from "@/components/auth/tenant-invitation-form";
import { OperationHeader } from "@/components/operations/page-header";
import { PortalAccessMessage } from "@/components/portal/portal-access-message";
import { PortalShell } from "@/components/portal/portal-shell";
import { Card } from "@/components/ui/card";
import { requireGymRole } from "@/lib/auth/gym-access";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { invitationResponse } from "@/lib/auth/onboarding-model";
import { membersDirectoryHref } from "@/lib/members/directory-filters";
import { readMemberProfile } from "@/lib/members/profile";
import { trainerRosterHref } from "@/lib/trainers/routes";
import { manageGymInvitation } from "./actions";

type Props = { params: Promise<{ gymId: string }>; searchParams: Promise<{ member?: string; role?: string }> };
const instant = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const stateLabel = { accepted: "Accepted", revoked: "Revoked", expired: "Expired", pending: "Pending" };

async function Content({ params, searchParams }: Props) {
  await connection();
  if (!localOnboardingOrigins()) notFound();
  const { gymId } = await params;
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return <PortalAccessMessage unavailable={access.kind === "unavailable"} />;
  const gym = access.membership;
  const query = await searchParams;
  const memberId = z.uuid().safeParse(query.member).data;
  const [member, invitations] = await Promise.all([
    memberId ? readMemberProfile(gym.gymId, memberId) : null,
    access.supabase.rpc("list_tenant_invitations", { p_gym: gym.gymId }, { get: true }),
  ]);
  const list = invitationResponse.safeParse(invitations.data).data;
  const linkedMember = member?.kind === "ready" && member.member.status === "active" ? member.member : null;
  return <PortalShell gymId={gym.gymId} backHref={query.role === "trainer" ? trainerRosterHref(gym.gymId) : membersDirectoryHref(gym.gymId)}
    backLabel="Return to roster" operational>
    <OperationHeader gym={gym.gymName} title="Tenant invitations" emblem={<Mail />}
      detail="Invite Trainers and Members to this gym through the local synthetic mailbox." />
    <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1fr)]">
      <Card className="p-5">
        <h2 className="mb-4 type-section-title">New invitation</h2>
        {list?.kind !== "ready" ? <p role="status">Local invitation provisioning is unavailable.</p> :
          query.member && !linkedMember ? <p role="alert">The intended member is unavailable in this gym.</p> :
            <TenantInvitationForm mode="issue" preset={query.role === "trainer" ? "trainer" : "member"}
              action={manageGymInvitation.bind(null, gym.gymId, randomUUID(), "issue", null, null)}
              member={linkedMember ? { id: linkedMember.id, label: linkedMember.full_name + " · " + linkedMember.member_number } : undefined} />}
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="type-section-title">Recent invitations</h2>
        {list?.kind === "ready" && list.rows.length ? <ul className="divide-y divide-border">
          {list.rows.map(row => {
            return <li key={row.id} className="space-y-2 py-3">
              <p className="break-all text-sm font-bold">{row.email}</p>
              <p className="text-xs text-muted-foreground">{row.role === "trainer" ? "Trainer" : "Member"} · {stateLabel[row.disposition]} · {instant.format(Date.parse(row.expires_at))} UTC</p>
              {row.disposition === "accepted" && row.role === "trainer" ? <Link href={trainerRosterHref(gym.gymId)} className="text-sm font-semibold underline">Open trainer roster</Link> : null}
              {row.disposition === "pending" || row.disposition === "expired" ? <div className="flex flex-wrap items-end gap-3">
                <TenantInvitationForm mode="resend" action={manageGymInvitation.bind(null, gym.gymId, randomUUID(), "resend", row.id, row.email)} />
                <TenantInvitationForm mode="revoke" action={manageGymInvitation.bind(null, gym.gymId, row.id, "revoke", row.id, null)} />
              </div> : null}
            </li>;
          })}
        </ul> : <p className="text-sm text-muted-foreground">{list?.kind === "ready" ? "No invitations have been issued." : "Invitation history is unavailable."}</p>}
      </Card>
    </div>
  </PortalShell>;
}

export default function GymInvitationsPage(props: Props) {
  return <Suspense fallback={<p role="status">Checking invitation access…</p>}><Content {...props} /></Suspense>;
}
