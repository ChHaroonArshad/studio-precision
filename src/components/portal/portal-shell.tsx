import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { signOut } from "@/app/(auth)/actions";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { BrandSurface, GymIdentity } from "@/components/brand/gym-identity";
import type { WorkspaceBrand } from "@/lib/gyms/branding";
import { readWorkspaceBrand } from "@/lib/gyms/read-branding";
import { cn } from "@/lib/utils";

export async function PortalShell({ children, backHref = "/account", backLabel = "Your account", operational = false, identity, gymId }: {
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
  operational?: boolean;
  identity?: WorkspaceBrand;
  gymId?: string;
}) {
  const brand = identity ?? (gymId ? await readWorkspaceBrand(gymId) : undefined);
  return (
    <BrandSurface className="min-h-dvh bg-background" identity={brand}>
      <a
        className="sr-only z-[60] focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-md focus:bg-surface-raised focus:px-4 focus:py-3"
        href="#portal-main"
      >
        Skip to content
      </a>
      <header className="border-b border-border bg-surface-raised">
        <div className={cn("mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8", operational && "max-w-7xl px-4 py-3 sm:px-8")}>
          <GymIdentity identity={brand} className="min-w-0 flex-1 basis-40" />
          <form action={signOut} className="shrink-0">
            <SignOutButton />
          </form>
        </div>
      </header>
      <main id="portal-main" tabIndex={-1} className={cn("mx-auto max-w-5xl px-5 pb-12 pt-7 sm:px-8 sm:pt-10", operational && "max-w-7xl px-4 pt-3 sm:px-8 sm:pt-5")}>
        <Link
          className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-bold text-[var(--gym-primary,var(--sage-deep))] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
          href={backHref}
          prefetch={false}
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{backLabel}</span>
        </Link>
        {children}
      </main>
    </BrandSurface>
  );
}
