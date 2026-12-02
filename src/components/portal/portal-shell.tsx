import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { signOut } from "@/app/(auth)/actions";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { BrandMark } from "@/components/brand/brand-mark";
import { cn } from "@/lib/utils";

export function PortalShell({ children, backHref = "/account", backLabel = "Your account", operational = false }: {
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
  operational?: boolean;
}) {
  return (
    <div className="min-h-dvh bg-background">
      <a
        className="sr-only z-[60] focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-md focus:bg-surface-raised focus:px-4 focus:py-3"
        href="#portal-main"
      >
        Skip to content
      </a>
      <header className="border-b border-border bg-surface-raised">
        <div className={cn("mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8", operational && "max-w-7xl px-4 py-3 sm:px-8")}>
          <BrandMark />
          <form action={signOut}>
            <SignOutButton />
          </form>
        </div>
      </header>
      <main id="portal-main" tabIndex={-1} className={cn("mx-auto max-w-5xl px-5 pb-12 pt-7 sm:px-8 sm:pt-10", operational && "max-w-7xl px-4 pt-3 sm:px-8 sm:pt-5")}>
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
