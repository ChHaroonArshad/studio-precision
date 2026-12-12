import { ChevronLeft, ChevronRight, ListFilter, Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { hasAdvancedDirectoryFilters, memberSearchLimit, membersDirectoryHref, type DirectoryFilters } from "@/lib/members/directory-filters";
import type { DirectoryOptions } from "@/lib/members/directory";
import { formatMembershipDate } from "@/lib/memberships/dates";
import { applyMemberDirectoryFilters } from "@/app/(portal)/gyms/[gymId]/admin/members/search-actions";

const controlClass = "motion-control h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-sm text-foreground shadow-sm transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-sage focus-visible:border-sage-deep focus-visible:ring-2 focus-visible:ring-sage/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

export function DirectoryFiltersForm({ gymId, filters, options }: { gymId: string; filters: DirectoryFilters; options?: DirectoryOptions }) {
  const filtered = filters.search || filters.status !== "all" || filters.sort || hasAdvancedDirectoryFilters(filters) || filters.invalid;
  const active = [
    filters.search && ["Search", filters.search, { search: "" }],
    filters.status !== "all" && ["Status", filters.status === "active" ? "Active" : "Archived", { status: "all" }],
    filters.sort && ["Sort", filters.sort === "number" ? "Member number" : "Name Z–A", { sort: undefined }],
    filters.plan && ["Plan", options?.plans.find(option => option.id === filters.plan)?.name ?? "Selected plan", { plan: undefined }],
    filters.trainer && ["Trainer", options?.trainers.find(option => option.id === filters.trainer)?.name ?? "Selected trainer", { trainer: undefined }],
    filters.contact && ["Contact", filters.contact === "provided" ? "Provided" : "Missing", { contact: undefined }],
    filters.membership && ["Membership", { current: "Current", upcoming: "Upcoming", expired: "Expired", suspended:"Suspended",
      cancelled:"Cancelled",none: "No terms" }[filters.membership], { membership: undefined }],
    filters.joinedFrom && ["Joined from", formatMembershipDate(filters.joinedFrom), { joinedFrom: undefined }],
    filters.joinedTo && ["Joined through", formatMembershipDate(filters.joinedTo), { joinedTo: undefined }],
  ] satisfies (false | "" | undefined | [string, string, Partial<DirectoryFilters>])[];
  return (
    <Form
      action={applyMemberDirectoryFilters.bind(null,gymId)}
      className="grid items-end gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(8rem,0.55fr)_minmax(9rem,0.55fr)_auto]"
      key={JSON.stringify(filters)}
      role="search"
    >
      <div>
        <label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="member-search">Search members</label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className={controlClass + " pl-9"}
            defaultValue={filters.search}
            id="member-search"
            maxLength={memberSearchLimit}
            name="q"
            placeholder="Name or member number"
            type="search"
          />
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="member-status">Status</label>
        <select className={controlClass} defaultValue={filters.status} id="member-status" name="status">
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      <div>
        <label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="member-sort">Sort by</label>
        <select className={controlClass} defaultValue={filters.sort ?? "name"} id="member-sort" name="sort">
          <option value="name">Name A–Z</option>
          <option value="name-desc">Name Z–A</option>
          <option value="number">Member number</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button className="min-h-11 border-sage/35 hover:border-sage hover:bg-sage-soft/70" size="lg" type="submit" variant="secondary"><ListFilter aria-hidden="true" />Apply filters</Button>
        {filtered ? (
          <Button asChild size="lg" variant="ghost">
            <Link href={membersDirectoryHref(gymId)} prefetch={false}>Clear filters</Link>
          </Button>
        ) : null}
      </div>
      {!filters.invalid && active.some(Boolean) ? <ul aria-label="Applied member filters" className="flex min-w-0 flex-wrap gap-2 sm:col-span-full">
        {active.map(item => item && <li key={item[0]} className="min-w-0 max-w-full">
          <Link href={membersDirectoryHref(gymId, { ...filters, ...item[2], page: 1 })} prefetch={false}
            aria-label={`Remove ${item[0].toLowerCase()} filter ${item[1]}`}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-sage/30 bg-sage-soft/65 px-2.5 text-sm font-semibold text-sage-deep hover:border-sage focus-visible:outline-2 focus-visible:outline-offset-2">
            <span className="[overflow-wrap:anywhere]">{item[0]} · {item[1]}</span><span aria-hidden="true">×</span>
          </Link>
        </li>)}
      </ul> : null}
      {options && <details className="min-w-0 rounded-xl border border-border p-3 sm:col-span-full" open={hasAdvancedDirectoryFilters(filters) || undefined}>
        <summary className="cursor-pointer rounded-sm text-sm font-bold text-sage-deep focus-visible:outline-2">
          {options.supportsContact ? "Membership, trainer, contact and join dates" : "Membership, trainer and join dates"}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Membership plan<select name="plan" defaultValue={filters.plan ?? ""} className={controlClass}>
            <option value="">All plans</option>{options.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
          </select></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Assigned trainer<select name="trainer" defaultValue={filters.trainer ?? ""} className={controlClass}>
            <option value="">All trainers</option>{options.trainers.map(trainer => <option key={trainer.id} value={trainer.id}>{trainer.name}</option>)}
          </select></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Membership status<select name="membership" defaultValue={filters.membership ?? "all"} className={controlClass}>
            <option value="all">Any membership status</option><option value="current">Current</option>
            <option value="upcoming">Upcoming</option><option value="expired">Expired</option>
            <option value="suspended">Suspended</option><option value="cancelled">Cancelled</option><option value="none">No terms</option>
          </select></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Joined from<input type="date" name="joinedFrom" defaultValue={filters.joinedFrom} className={controlClass} /></label>
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Joined through<input type="date" name="joinedTo" defaultValue={filters.joinedTo} className={controlClass} /></label>
          {options.supportsContact ? <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Contact information
            <select name="contact" defaultValue={filters.contact ?? ""} className={controlClass}>
              <option value="">Any contact status</option><option value="provided">Email or phone provided</option>
              <option value="missing">No email or phone</option>
            </select>
          </label> : null}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Filters use the gym’s calendar and the term covering today, the next scheduled term, or the latest historical term.</p>
        <Button size="sm" className="mt-2" type="submit" variant="secondary">Apply advanced filters</Button>
      </details>}
    </Form>
  );
}

export function DirectoryPagination({ gymId, filters, hasNext }: {
  gymId: string;
  filters: DirectoryFilters;
  hasNext: boolean;
}) {
  return (
    <nav aria-label="Members directory pagination" className="flex flex-wrap items-center gap-2">
      {filters.page > 1 ? (
        <Button asChild variant="secondary">
          <Link aria-label="Previous page" href={membersDirectoryHref(gymId, { ...filters, page: filters.page - 1 })} prefetch={false}>
            <ChevronLeft aria-hidden="true" />
            Previous
          </Link>
        </Button>
      ) : <Button disabled variant="secondary"><ChevronLeft aria-hidden="true" />Previous</Button>}
      <span aria-current="page" className="px-2 text-sm font-semibold tabular-nums text-muted-foreground">Page {filters.page}</span>
      {hasNext ? (
        <Button asChild variant="secondary">
          <Link aria-label="Next page" href={membersDirectoryHref(gymId, { ...filters, page: filters.page + 1 })} prefetch={false}>
            Next
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : <Button disabled variant="secondary">Next<ChevronRight aria-hidden="true" /></Button>}
    </nav>
  );
}
