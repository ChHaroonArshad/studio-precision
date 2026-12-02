import { KeyRound, MailCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { acceptInvitation, verifyInvitationEmail } from "@/app/(portal)/platform/actions";
import { OperationHeader, PanelHeading } from "@/components/operations/page-header";
import { AcceptInvitationForm, InvitationCodeForm } from "@/components/platform/forms";
import { PortalShell } from "@/components/portal/portal-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { readAccountUser } from "@/lib/auth/require-user";

export const metadata: Metadata = { title: "Gym Admin invitation", robots: { index: false, follow: false }, referrer: "no-referrer" };
type Props = { params: Promise<{ invitationId: string }> };

async function InvitationContent({ params }: Props) {
  await connection();
  const { invitationId } = await params;
  if (!z.uuid().safeParse(invitationId).success) notFound();
  const user = await readAccountUser();
  if (user.kind === "recovery" || user.kind === "recovery-expired") redirect("/update-password");
  return <>
    <OperationHeader gym="Studio onboarding" title="Gym Admin invitation" emblem={<KeyRound />}
      detail="Use the email address that received the invitation to join your gym’s workspace." />
    <Card className="mt-5 max-w-xl space-y-4 rounded-2xl p-5 sm:p-6">
      {user.kind === "authenticated" ? <>
        <PanelHeading title="Join your gym" detail="Confirm your name to activate the invitation." icon={<MailCheck aria-hidden="true" />} />
        {user.email ? <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Signed in as {user.email}</p> : null}
        <AcceptInvitationForm action={acceptInvitation.bind(null, invitationId)} />
      </> : user.kind === "missing" ? <>
        <PanelHeading title="Confirm your email" detail="Enter the code from your Supabase Auth invitation email." icon={<MailCheck aria-hidden="true" />} />
        <InvitationCodeForm action={verifyInvitationEmail.bind(null, invitationId)} />
        <div className="border-t border-border pt-4 text-sm text-muted-foreground">
          Already have an account? Sign in and reopen the invitation in this browser.
          <Button asChild variant="ghost" className="mt-1"><Link href="/login">Sign in</Link></Button>
        </div>
      </> : <p role="status" className="text-sm">We couldn’t verify your session. Try again shortly.</p>}
    </Card>
  </>;
}

export default function InvitationPage(props: Props) {
  return <PortalShell operational><Suspense fallback={<p className="mt-5 text-sm" role="status">Loading invitation…</p>}>
    <InvitationContent {...props} />
  </Suspense></PortalShell>;
}
