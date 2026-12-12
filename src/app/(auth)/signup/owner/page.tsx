import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuthLoading } from "@/components/auth/auth-loading";
import { AuthShell } from "@/components/auth/auth-shell";
import { OwnerOnboardingForm } from "@/components/auth/owner-onboarding-form";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { startOwnerSignup } from "./actions";

async function Content({ query }: { query: Promise<{ verification?: string }> }) {
  await connection();
  if (!localOnboardingOrigins()) notFound();
  return <AuthShell mode="signup">
    {(await query).verification === "failed" ? <p role="alert" className="mb-4 rounded-md bg-surface-muted p-3 text-sm">The verification link is unavailable. Open the latest link in the browser that requested it.</p> : null}
    <OwnerOnboardingForm action={startOwnerSignup} />
  </AuthShell>;
}

export default function OwnerSignupPage({ searchParams }: { searchParams: Promise<{ verification?: string }> }) {
  return <Suspense fallback={<AuthLoading />}><Content query={searchParams} /></Suspense>;
}
