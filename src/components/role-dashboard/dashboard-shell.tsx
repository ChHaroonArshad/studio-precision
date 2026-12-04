import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { signOut } from "@/app/(auth)/actions";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { BrandSurface } from "@/components/brand/gym-identity";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { WorkspaceBrand } from "@/lib/gyms/branding";

import { dashboardDefinitions, type DashboardRole } from "./config";
import { RoleMobileNavigation, RoleSidebar } from "./navigation";

export function RoleDashboardShell({ role, scope, preview, identity, children }: {
  role: DashboardRole; scope: string; preview: boolean; identity?: WorkspaceBrand; children: ReactNode;
}) {
  const navigation = { role, scope, preview, identity };

  return (
    <BrandSurface identity={identity} className="min-h-dvh bg-background lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a className="sr-only z-[60] focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-md focus:bg-surface-raised focus:px-4 focus:py-3"
        href="#role-main">Skip to content</a>
      <RoleSidebar {...navigation} />
      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-border/80 bg-surface/95 backdrop-blur-sm">
          <div className="mx-auto flex min-h-[4rem] max-w-[90rem] items-center justify-between gap-3 px-4 py-2 sm:px-7 xl:px-10">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <RoleMobileNavigation {...navigation} />
              <div className="min-w-0">
                <span className="block text-sm leading-tight font-bold text-foreground [overflow-wrap:anywhere]">{dashboardDefinitions[role].navTitle}</span>
                <span className="block truncate text-xs font-semibold text-[var(--gym-primary,var(--muted-foreground))] lg:hidden">{identity?.brand?.display_name ?? scope}</span>
              </div>
            </div>
            {preview ? <Badge className="shrink-0" variant="gold">Preview data</Badge> : (
              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                <Link aria-label="Your account"
                  className="inline-flex size-10 items-center justify-center gap-1.5 rounded-md px-1 text-sm font-semibold text-sage-deep underline-offset-4 hover:bg-sage-soft hover:underline sm:w-auto"
                  href="/account" prefetch={false}>
                  <span className="hidden sm:inline">Your account</span><ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
                <form action={signOut}><SignOutButton /></form>
              </div>
            )}
          </div>
        </header>
        <main className="mx-auto w-full min-w-0 max-w-[90rem] p-4 pb-10 sm:p-7 sm:pb-12 xl:px-10" id="role-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </BrandSurface>
  );
}

export function RoleDashboardLoading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-[80rem] space-y-5 p-5 sm:p-8 lg:pt-10">
      <p className="text-sm font-semibold text-muted-foreground" role="status">Loading workspace…</p>
      <Skeleton className="h-48 w-full rounded-lg motion-reduce:animate-none" />
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton className="h-24 w-full rounded-lg motion-reduce:animate-none" key={index} />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <Skeleton className="h-48 w-full rounded-lg motion-reduce:animate-none" />
        <Skeleton className="h-48 w-full rounded-lg motion-reduce:animate-none" />
      </div>
    </main>
  );
}
