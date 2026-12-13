import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthShell } from "@/components/auth/auth-shell";
import { AuthLoading } from "@/components/auth/auth-loading";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to the Studio Precision management workspace.",
};

type LoginPageProps = {
  searchParams: Promise<{ mode?: string | string[]; status?: string | string[] }>;
};

async function LoginMode({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const mode = params.mode === "recovery" ? "recovery" : "login";
  const messages: Record<string, string> = {
    "password-updated": "Password updated. Sign in with your new password.",
    "recovery-expired": "This reset link is invalid or expired. Request a new link and open it in the browser where you asked for it.",
    "session-required": "Sign in to continue. If your session expired, sign in again.",
    "application-suspended": "Your Studio Precision access is suspended. Contact support about restoring access.",
    "signed-out": "You’ve been signed out on this device.",
  };
  const notice = typeof params.status === "string" && Object.hasOwn(messages, params.status)
    ? messages[params.status] : undefined;

  return <LoginForm key={mode} mode={mode} notice={notice} />;
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <AuthShell mode="login">
      <Suspense fallback={<AuthLoading />}>
        <LoginMode searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
