import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthLoading } from "@/components/auth/auth-loading";
import { AuthShell } from "@/components/auth/auth-shell";
import { OwnerOnboardingForm } from "@/components/auth/owner-onboarding-form";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { ownerProfile } from "@/lib/auth/onboarding-model";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { finishOwnerSignup } from "../actions";

async function Content() {
  await connection();
  if (!localOnboardingOrigins()) notFound();
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated" || !user.emailVerified) {
    return <AuthShell mode="signup"><p role="status">Verify your email to continue owner setup.</p></AuthShell>;
  }
  const { data } = await user.supabase.auth.getUser();
  const draft = ownerProfile.safeParse(data.user?.user_metadata?.owner_onboarding_draft);
  return <AuthShell mode="signup"><OwnerOnboardingForm action={finishOwnerSignup} draft={draft.data} setup /></AuthShell>;
}

export default function OwnerSetupPage() {
  return <Suspense fallback={<AuthLoading />}><Content /></Suspense>;
}
