"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import type { ContactSearchState } from "@/app/(portal)/gyms/[gymId]/admin/members/search-actions";
import { Button } from "@/components/ui/button";
import { attendanceHref, type AttendanceFilters } from "@/lib/attendance/filters";
import { memberProfileHref, type DirectoryFilters } from "@/lib/members/directory-filters";

export function PrivateMemberSearch({ action, gymId, filters, attendance, permalink }: {
  action: (state: ContactSearchState, data: FormData) => Promise<ContactSearchState>;
  gymId: string;
  filters?: DirectoryFilters;
  attendance?: AttendanceFilters;
  permalink: string;
}) {
  const [search, setSearch] = useState("");
  const [state, submit, pending] = useActionState(action, { kind:"idle" }, permalink);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.kind !== "idle") feedback.current?.focus();
  }, [state]);
  return <details className="rounded-xl border border-border p-3 sm:col-span-full" open={state.kind !== "idle" || undefined}>
    <summary id="private-member-search" className="scroll-mt-6 cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2">
      {attendance ? "Find by phone" : "Find by email or phone"}
    </summary>
    <form action={submit} aria-busy={pending} className="mt-3 space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1.5 text-sm font-semibold">
          {attendance ? "Phone number or fragment" : "Email address or phone digits"}
          <input name="contactSearch" type="text" inputMode={attendance ? "tel" : undefined} autoComplete="off" maxLength={200} required
            value={search} onChange={event => setSearch(event.target.value)}
            className="h-11 min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep" />
        </label>
        <Button disabled={pending} type="submit" variant="secondary">Find member</Button>
      </div>
      {pending ? <p role="status" className="text-sm text-muted-foreground">Searching…</p> : null}
      {state.kind === "error" && !pending ? <p ref={feedback} tabIndex={-1} role="alert" className="text-sm font-semibold text-danger">{state.message}</p> : null}
      {state.kind === "results" && !pending ? <>
        <p ref={feedback} tabIndex={-1} role="status" className="text-sm font-semibold text-muted-foreground">
          {state.rows.length ? `${state.rows.length} matches on this page` : "No matching members on this page"}
        </p>
        <ul className="divide-y divide-border">
          {state.rows.map(row => <li className="flex flex-wrap items-center justify-between gap-2 py-2.5" key={row.id}>
            <span className="min-w-0 text-sm [overflow-wrap:anywhere]"><strong>{row.name}</strong> <span className="tabular-nums text-muted-foreground">{row.number}</span></span>
            <Button asChild size="sm" variant="secondary"><Link prefetch={false}
              href={attendance ? attendanceHref(gymId,{ ...attendance,lookup:"",candidate:row.id })+"#check-in" : memberProfileHref(gymId,row.id,filters)}>
              {attendance ? "Select for check-in" : "Open profile"}
            </Link></Button>
          </li>)}
        </ul>
        {search && (state.page>1 || state.hasNext) ? <div className="flex gap-2">
          {state.page>1 ? <Button name="contactPage" value={state.page-1} type="submit" size="sm" variant="secondary">Previous results</Button> : null}
          {state.hasNext ? <Button name="contactPage" value={state.page+1} type="submit" size="sm" variant="secondary">More results</Button> : null}
        </div> : null}
      </> : null}
    </form>
  </details>;
}
