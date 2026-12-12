import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { memberInitials, MemberStatus } from "@/components/members/member-identity";
import { MotionSurface } from "@/components/ui/motion-surface";
import type { DirectoryMember } from "@/lib/members/directory";
import { memberProfileHref, type DirectoryFilters } from "@/lib/members/directory-filters";

function ContactDetails({ member }: { member: DirectoryMember }) {
  if (!member.contact_email && !member.contact_phone) return null;
  return <span className="mt-0.5 block space-y-0.5 pb-1 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">
    {member.contact_email ? <span className="block"><span className="sr-only">Email: </span>{member.contact_email}</span> : null}
    {member.contact_phone ? <span className="block tabular-nums"><span className="sr-only">Phone: </span>{member.contact_phone}</span> : null}
  </span>;
}

export function MembersTable({ gymId, members, filters }: {
  gymId: string;
  members: readonly DirectoryMember[];
  filters: DirectoryFilters;
}) {
  function avatar(name: string) {
    return <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-sage/20 bg-sage-soft/70 text-xs font-extrabold text-sage-deep">{memberInitials(name)}</span>;
  }

  return (
    <>
    <div aria-label="Members table" className="hidden outline-offset-[-3px] md:block" role="region" tabIndex={0}>
      <table className="w-full table-fixed text-left text-sm">
        <caption className="sr-only">Member names, operational contact details, numbers and statuses</caption>
        <thead className="border-y border-border bg-[#f0ede4] text-[0.7rem] tracking-[0.1em] text-muted-foreground uppercase">
          <tr>
            <th className="px-3 py-3 font-semibold sm:px-6" scope="col">Member name</th>
            <th className="w-[31%] px-3 py-3 font-semibold sm:px-6" scope="col">Member number</th>
            <th className="w-24 px-2 py-3 font-semibold sm:w-36 sm:px-6" scope="col">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {members.map((member) => (
            <tr className="group motion-control transition-colors hover:bg-sage-soft/35 focus-within:bg-sage-soft/35" key={member.id ?? member.member_number}>
              <th className="px-6 py-2.5 text-left font-bold text-foreground [overflow-wrap:anywhere]" scope="row">
                <div className="flex min-w-0 items-center gap-3">
                  {avatar(member.full_name)}
                  <div className="min-w-0">
                  {member.id ? <Link className="inline-flex min-h-10 min-w-0 items-center gap-2 rounded-sm underline-offset-4 hover:underline"
                    href={memberProfileHref(gymId, member.id, filters)} prefetch={false}>{member.full_name}<ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-sage-deep" /></Link> : member.full_name}
                  <ContactDetails member={member} />
                  </div>
                </div>
              </th>
              <td className="px-3 py-4 font-medium tabular-nums text-muted-foreground [overflow-wrap:anywhere] sm:px-6">{member.member_number}</td>
              <td className="px-2 py-4 sm:px-6">
                <MemberStatus active={member.status === "active"} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <ul aria-label="Members" className="grid min-w-0 gap-2.5 border-t border-border bg-background/45 p-3.5 sm:grid-cols-2 md:hidden">
      {members.map((member) => {
        const contents = <>
          {avatar(member.full_name)}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold [overflow-wrap:anywhere]">{member.full_name}</span>
            <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground [overflow-wrap:anywhere]">{member.member_number}</span>
            <ContactDetails member={member} />
          </span>
          <MemberStatus active={member.status === "active"} />
        </>;
        const card = "motion-control flex min-h-16 min-w-0 items-center gap-2.5 rounded-xl border border-border bg-surface-raised p-3 shadow-soft transition-colors hover:border-sage active:bg-sage-soft";
        return <li className="min-w-0" key={member.id ?? member.member_number}>
          <MotionSurface className="rounded-xl" press>
            {member.id ? <Link className={card} href={memberProfileHref(gymId, member.id, filters)} prefetch={false}>{contents}</Link> : <div className={card}>{contents}</div>}
          </MotionSurface>
        </li>;
      })}
    </ul>
    </>
  );
}
