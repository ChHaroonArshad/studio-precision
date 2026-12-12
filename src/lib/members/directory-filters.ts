import { isCalendarDate } from "@/lib/memberships/dates";
import { publicMemberSearch } from "./search-privacy";

export const membersPageSize = 20;
export const memberSearchLimit = 200;

export type MemberStatus = "active" | "archived";
export type DirectoryFilters = {
  search: string;
  status: MemberStatus | "all";
  sort?: "name-desc" | "number";
  plan?: string;
  trainer?: string;
  membership?: "current" | "upcoming" | "expired" | "suspended" | "cancelled" | "none";
  contact?: "provided" | "missing";
  joinedFrom?: string;
  joinedTo?: string;
  invalid?: boolean;
  page: number;
};

export type DirectorySearchParams = Record<string, string | string[] | undefined>;

const identifier = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parseDirectoryFilters({ q, status, sort, page, plan, trainer, membership, contact, joinedFrom, joinedTo }: DirectorySearchParams,
  hideContactSearch = false): DirectoryFilters {
  const parsedPage = typeof page === "string" && /^[1-9]\d*$/.test(page) ? Number(page) : 1;
  const checked = (value: string | string[] | undefined, test: (value: string) => boolean) =>
    typeof value === "string" && test(value) ? value : undefined;
  const from = checked(joinedFrom, isCalendarDate);
  const to = checked(joinedTo, isCalendarDate);
  const planID = checked(plan, value => identifier.test(value))?.toLowerCase();
  const trainerID = checked(trainer, value => identifier.test(value))?.toLowerCase();
  const term = membership === "current" || membership === "upcoming" || membership === "expired" ||
    membership === "suspended" || membership === "cancelled" || membership === "none" ? membership : undefined;
  const contactFilter = contact === "provided" || contact === "missing" ? contact : undefined;
  const invalid = Boolean((joinedFrom && !from) || (joinedTo && !to) || (from && to && from > to)
    || (plan && !planID) || (trainer && !trainerID) || (membership && !term && membership !== "all")
    || (contact && !contactFilter));
  const search = typeof q === "string" ? Array.from(q.replaceAll("\0", "").trim()).slice(0, memberSearchLimit).join("") : "";
  return {
    search: hideContactSearch ? publicMemberSearch(search) : search,
    status: status === "active" || status === "archived" ? status : "all",
    sort: sort === "name-desc" || sort === "number" ? sort : undefined,
    plan: planID, trainer: trainerID, membership: term, contact: contactFilter, joinedFrom: from, joinedTo: to, invalid,
    page: parsedPage <= 10000 ? parsedPage : 1,
  };
}

export function hasAdvancedDirectoryFilters(filters: DirectoryFilters) {
  return Boolean(filters.plan || filters.trainer || filters.membership || filters.contact || filters.joinedFrom || filters.joinedTo);
}

function withDirectoryFilters(path: string, filters?: DirectoryFilters) {
  if (!filters) return path;

  const params = new URLSearchParams();
  const search = publicMemberSearch(filters.search);
  if (search) params.set("q", search);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.sort) params.set("sort", filters.sort);
  for (const key of ["plan", "trainer", "membership", "contact", "joinedFrom", "joinedTo"] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.size ? path + "?" + params.toString() : path;
}

export function membersDirectoryHref(gymId: string, filters?: DirectoryFilters) {
  return withDirectoryFilters("/gyms/" + gymId + "/admin/members", filters);
}

export function memberIntakeHref(gymId: string, filters?: DirectoryFilters) {
  return withDirectoryFilters(membersDirectoryHref(gymId) + "/new", filters);
}

export function memberProfileHref(gymId: string, memberId: string, filters?: DirectoryFilters) {
  return withDirectoryFilters(membersDirectoryHref(gymId) + "/" + memberId, filters);
}
