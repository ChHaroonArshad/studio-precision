import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { signOut } from "@/app/(auth)/actions";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { BrandMark } from "@/components/brand/brand-mark";

export function PortalShell({ children, backHref = "/account", backLabel = "Your account" }: {
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border bg-surface-raised">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <BrandMark />
          <form action={signOut}>
            <SignOutButton />
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-12 pt-7 sm:px-8 sm:pt-10">
        <Link
          className="inline-flex min-h-10 items-center gap-2 rounded-sm text-sm font-bold text-sage-deep underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
          href={backHref}
          prefetch={false}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {backLabel}
        </Link>
        {children}
      </main>
    </div>
  );
}
