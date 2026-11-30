import { ChevronLeft, ChevronRight, ListFilter, Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { memberSearchLimit, membersDirectoryHref, type DirectoryFilters } from "@/lib/members/directory-filters";

const controlClass = "motion-control h-11 w-full min-w-0 rounded-lg border border-border-strong bg-surface-raised px-3 text-sm text-foreground shadow-sm transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-sage focus-visible:border-sage-deep focus-visible:ring-2 focus-visible:ring-sage/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep";

export function DirectoryFiltersForm({ gymId, filters }: { gymId: string; filters: DirectoryFilters }) {
  const filtered = filters.search || filters.status !== "all";
  return (
    <Form
      action={membersDirectoryHref(gymId)}
      className="grid gap-x-4 gap-y-3 min-[480px]:grid-cols-[minmax(0,1fr)_minmax(8rem,0.45fr)] lg:grid-cols-[minmax(0,1.3fr)_minmax(8rem,0.55fr)_auto] lg:items-end"
      key={JSON.stringify([filters.search, filters.status])}
      prefetch={false}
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
      <div className="flex flex-wrap items-center gap-2 min-[480px]:col-span-2 lg:col-span-1">
        <Button className="min-h-11 border-sage/35 hover:border-sage hover:bg-sage-soft/70" size="lg" type="submit" variant="secondary"><ListFilter aria-hidden="true" />Apply filters</Button>
        {filtered ? (
          <Button asChild size="lg" variant="ghost">
            <Link href={membersDirectoryHref(gymId)} prefetch={false}>Clear filters</Link>
          </Button>
        ) : null}
      </div>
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
