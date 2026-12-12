import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/components/auth/auth-shell";
import { SignupForm } from "@/components/auth/signup-form";
import { Button } from "@/components/ui/button";
import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";

export const metadata: Metadata = {
  title: "Request access",
  description: "Request private onboarding access to Studio Precision.",
};

export default function SignupPage() {
  if (process.env.NODE_ENV !== "development") {
    return <AuthShell mode="login">
      <div className="space-y-4">
        <p className="type-label text-sage-deep">Private onboarding</p>
        <h2 className="text-3xl font-semibold tracking-tight">Access by invitation</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Ask your gym administrator or Studio Precision onboarding contact for an invitation.
          If you already have an account, sign in with the email your studio uses.
        </p>
        <Button asChild><Link href="/login">Sign in</Link></Button>
      </div>
    </AuthShell>;
  }
  return (
    <AuthShell mode="signup">
      {localOnboardingOrigins() ? <Link href="/signup/owner" className="mb-4 block text-sm font-bold text-sage-deep underline">Register a local test gym</Link> : null}
      <SignupForm />
    </AuthShell>
  );
}
