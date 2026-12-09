import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { signOut } from "@/app/(auth)/actions";
import { AuthLoading } from "@/components/auth/auth-loading";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { WorkspaceList } from "@/components/portal/workspace-list";
import { InstallGuide } from "@/components/pwa/install-guide";
import { resolveActiveGymMemberships } from "@/lib/auth/gym-access";
import { requireAuthenticatedUser } from "@/lib/auth/require-user";
import { readPlatformAccess } from "@/lib/platform/access";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

async function AccountContent() {
  await connection();
  const account = await requireAuthenticatedUser();
  if (account.kind === "unavailable") {
    return (
      <div role="alert">
        <h2 className="text-2xl font-semibold text-foreground">We couldn’t check your session</h2>
        <p className="mt-3 text-muted-foreground">Please try again in a moment.</p>
        <Link className="mt-4 inline-block rounded-sm font-bold text-sage-deep" href="/login">Return to sign in</Link>
      </div>
    );
  }

  const [access, platform] = await Promise.all([resolveActiveGymMemberships(account), readPlatformAccess(account)]);

  return (
    <div>
      <p className="type-label text-sage-deep">Your account</p>
      <h2 className="mt-2 text-[clamp(2rem,5vw,2.75rem)] font-semibold leading-[1.12] tracking-[-0.035em] text-foreground">
        You’re signed in
      </h2>
      {account.email ? <p className="mt-3 break-all text-sm font-semibold text-foreground">{account.email}</p> : null}
      <div className="mt-5">
        {access.kind === "ready" ? <WorkspaceList memberships={access.memberships} /> : (
          <div className="rounded-md border border-border bg-background/55 p-4" role="status">
            <h3 className="text-sm font-bold text-foreground">Workspace access is temporarily unavailable</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">You’re still signed in. Try again later or contact your studio.</p>
          </div>
        )}
      </div>
      {platform.kind === "ready" || platform.kind === "step_up" ? (
        <Link className="mt-5 inline-flex min-h-10 items-center rounded-md border border-border bg-surface-raised px-4 text-sm font-bold text-sage-deep hover:border-sage-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
          href="/platform" prefetch={false}>Platform workspace</Link>
      ) : null}
      <form action={signOut} className="mt-7">
        <SignOutButton />
      </form>
      <Link href="/profile" prefetch={false}
        className="mt-3 inline-flex min-h-11 items-center rounded-sm text-sm font-bold text-sage-deep underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep">
        Edit your profile
      </Link>
      <InstallGuide />
    </div>
  );
}

export default function AccountPage() {
  return (
    <AuthShell mode="login">
      <Suspense fallback={<AuthLoading />}>
        <AccountContent />
      </Suspense>
    </AuthShell>
  );
}
