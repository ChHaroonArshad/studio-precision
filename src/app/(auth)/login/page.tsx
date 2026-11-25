import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to the Studio Precision management workspace.",
};

type LoginPageProps = {
  searchParams: Promise<{ mode?: string | string[] }>;
};

async function LoginMode({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const mode = params.mode === "recovery" ? "recovery" : "login";

  return <LoginForm key={mode} mode={mode} />;
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <AuthShell mode="login">
      <Suspense fallback={<LoginForm />}>
        <LoginMode searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
