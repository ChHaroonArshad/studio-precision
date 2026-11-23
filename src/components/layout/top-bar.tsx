import { Bell, Search } from "lucide-react";

import { MobileNavigation } from "@/components/layout/mobile-navigation";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export function TopBar() {
  return (
    <header className="sticky top-0 z-30 flex h-[4.75rem] items-center gap-3 border-b border-border/80 bg-background/90 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      <MobileNavigation />

      <form className="relative hidden w-full max-w-[32rem] md:block" role="search">
        <label className="sr-only" htmlFor="workspace-search">
          Search the workspace
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <input
          className="h-10 w-full rounded-md border border-transparent bg-surface-muted/65 pl-10 pr-4 text-sm text-foreground outline-none transition-[background-color,border-color,box-shadow] duration-300 placeholder:text-muted focus:border-sage/60 focus:bg-surface-raised focus:shadow-sm"
          id="workspace-search"
          placeholder="Search members, payments, attendance"
          type="search"
        />
      </form>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <Button aria-label="View notifications" className="relative" type="button" variant="icon">
          <Bell aria-hidden="true" />
          <span className="absolute right-2 top-2 size-1.5 rounded-full bg-gold ring-2 ring-surface" />
        </Button>

        <button
          className="flex min-h-10 items-center gap-3 rounded-md px-1.5 py-1 text-left transition-colors duration-300 hover:bg-surface-muted"
          type="button"
        >
          <Avatar initials="AM" label="Amina Malik" />
          <span className="hidden min-w-0 sm:block">
            <span className="block truncate text-sm font-semibold text-foreground">Amina Malik</span>
            <span className="block truncate text-xs text-muted-foreground">Gym Admin</span>
          </span>
        </button>
      </div>
    </header>
  );
}
