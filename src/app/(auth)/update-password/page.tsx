import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { signOut } from "@/app/(auth)/actions";
import { AuthLoading } from "@/components/auth/auth-loading";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { UpdatePasswordForm } from "@/components/auth/update-password-form";
import { recoveryExpiredPath } from "@/lib/auth/recovery-url";
import { readVerifiedSession } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Update password", robots: { index: false } };

async function RecoveryContent() {
  await connection();
  const kind = await readRecoveryStatus();
  if (kind === "unavailable") {
    return (
      <div role="alert">
        <h2 className="text-2xl font-semibold text-foreground">We couldn’t check your reset link</h2>
        <p className="mt-3 text-muted-foreground">Try reloading in a moment.</p>
        <Link className="mt-4 inline-block rounded-sm font-bold text-sage-deep" href="/login?mode=recovery">Request a new link</Link>
      </div>
    );
  }
  if (kind !== "recovery") redirect(recoveryExpiredPath);

  return (
    <div>
      <p className="type-label text-sage-deep">Account recovery</p>
      <h2 className="mt-2 text-[clamp(2rem,5vw,2.75rem)] font-semibold leading-[1.12] tracking-[-0.035em] text-foreground">
        Choose a new password
      </h2>
      <p className="mb-7 mt-3 text-base leading-7 text-muted-foreground">
        Use a strong password unique to Studio Precision. You’ll sign in again after updating it.
      </p>
      <UpdatePasswordForm />
      <form action={signOut} className="mt-5">
        <SignOutButton />
      </form>
    </div>
  );
}

async function readRecoveryStatus() {
  try {
    const supabase = await createServerSupabaseClient();
    return (await readVerifiedSession(supabase)).kind;
  } catch {
    return "unavailable";
  }
}

export default function UpdatePasswordPage() {
  return (
    <AuthShell mode="login">
      <Suspense fallback={<AuthLoading />}>
        <RecoveryContent />
      </Suspense>
    </AuthShell>
  );
}
