import type { ReactNode } from "react";

import { SidebarContent } from "@/components/layout/sidebar-content";
import { TopBar } from "@/components/layout/top-bar";

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="min-h-screen bg-background">
      <a
        className="fixed left-4 top-4 z-[60] -translate-y-24 rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-white transition-transform focus:translate-y-0"
        href="#main-content"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[16.5rem] border-r border-border/80 lg:block">
        <SidebarContent />
      </aside>

      <div className="min-h-screen lg:pl-[16.5rem]">
        <TopBar />
        <main className="mx-auto w-full max-w-[96rem] p-4 sm:p-6 lg:p-8 xl:px-10" id="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
