import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import type { DirectoryMember } from "@/lib/members/directory";
import { memberProfileHref, type DirectoryFilters } from "@/lib/members/directory-filters";

export function MembersTable({ gymId, members, filters }: {
  gymId: string;
  members: readonly DirectoryMember[];
  filters: DirectoryFilters;
}) {
  return (
    <div aria-label="Members table" className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep" role="region" tabIndex={0}>
      <table className="w-full table-fixed text-left text-sm">
        <caption className="sr-only">Member names, numbers, and statuses</caption>
        <thead className="border-y border-border bg-surface-muted/60 text-xs text-muted-foreground sm:text-sm">
          <tr>
            <th className="px-3 py-3 font-semibold sm:px-6" scope="col">Member name</th>
            <th className="w-[31%] px-3 py-3 font-semibold sm:px-6" scope="col">Member number</th>
            <th className="w-24 px-2 py-3 font-semibold sm:w-36 sm:px-6" scope="col">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {members.map((member) => (
            <tr className="motion-control transition-colors hover:bg-sage-soft/35" key={member.id ?? member.member_number}>
              <th className="px-3 py-4 text-left font-semibold text-foreground [overflow-wrap:anywhere] sm:px-6" scope="row">
                {member.id ? (
                  <Link className="rounded-sm text-sage-deep underline decoration-sage/60 underline-offset-4 hover:decoration-current"
                    href={memberProfileHref(gymId, member.id, filters)} prefetch={false}>{member.full_name}</Link>
                ) : member.full_name}
              </th>
              <td className="px-3 py-4 font-medium tabular-nums text-muted-foreground [overflow-wrap:anywhere] sm:px-6">{member.member_number}</td>
              <td className="px-2 py-4 sm:px-6">
                <Badge variant={member.status === "active" ? "sage" : "neutral"}>
                  {member.status === "active" ? "Active" : "Archived"}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
