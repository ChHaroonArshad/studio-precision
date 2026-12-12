import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthLoading } from "@/components/auth/auth-loading";
import { AuthShell } from "@/components/auth/auth-shell";
import { JoinTenantForm } from "@/components/auth/tenant-invitation-form";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { readAccountUser } from "@/lib/auth/require-user";
import { acceptGymInvitation } from "./actions";

async function Content() {
  await connection();
  if (!localOnboardingOrigins()) notFound();
  const session = await readAccountUser();
  return <AuthShell mode="signup"><JoinTenantForm action={acceptGymInvitation}
    signedIn={session.kind === "authenticated" && session.emailVerified} /></AuthShell>;
}

export default function TenantJoinPage() {
  return <Suspense fallback={<AuthLoading />}><Content /></Suspense>;
}
