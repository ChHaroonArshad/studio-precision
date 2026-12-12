import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthLoading } from "@/components/auth/auth-loading";
import { AuthShell } from "@/components/auth/auth-shell";
import { JoinTenantForm } from "@/components/auth/tenant-invitation-form";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { readAccountUser } from "@/lib/auth/require-user";
import { acceptGymInvitation, startInvitedSignup } from "./actions";

type Props = { searchParams: Promise<{ verification?: string | string[] }> };

async function Content({ searchParams }: Props) {
  await connection();
  if (!localOnboardingOrigins()) notFound();
  const [session, query] = await Promise.all([readAccountUser(), searchParams]);
  return <AuthShell mode="signup"><JoinTenantForm action={acceptGymInvitation} signup={startInvitedSignup}
    verificationFailed={query.verification === "failed"}
    signedIn={session.kind === "authenticated" && session.emailVerified} /></AuthShell>;
}

export default function TenantJoinPage(props: Props) {
  return <Suspense fallback={<AuthLoading />}><Content {...props} /></Suspense>;
}
