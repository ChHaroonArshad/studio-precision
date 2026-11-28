import Link from "next/link";
import { ArrowUpRight, Building2 } from "lucide-react";

import { gymPortalHref, gymPortals } from "@/config/portals";
import type { GymMembership } from "@/lib/auth/gym-access";

export function WorkspaceList({ memberships }: { memberships: readonly GymMembership[] }) {
  if (!memberships.length) {
    return (
      <div className="rounded-md border border-border bg-background/55 p-4">
        <h3 className="text-sm font-bold text-foreground">No active workspaces</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">Contact your studio for access to a workspace.</p>
      </div>
    );
  }

  const workspaces = [...memberships].sort((first, second) => first.gymName.localeCompare(second.gymName));

  return (
    <section aria-labelledby="workspace-heading">
      <h3 className="text-sm font-bold text-foreground" id="workspace-heading">
        {workspaces.length > 1 ? "Choose a workspace" : "Your workspace"}
      </h3>
      <ul className="mt-3 grid gap-2">
        {workspaces.map(({ gymId, gymName, role }) => (
          <li className="min-w-0" key={gymId}>
            <Link
              className="motion-control flex min-w-0 items-center gap-3 rounded-md border border-border bg-surface-raised px-4 py-3 transition-colors hover:border-sage hover:bg-sage-soft/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
              href={gymPortalHref(gymId, role)}
              prefetch={false}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-sage-soft text-sage-deep">
                <Building2 aria-hidden="true" className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-bold text-foreground">{gymName}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{gymPortals[role].title}</span>
              </span>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-sage-deep" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
