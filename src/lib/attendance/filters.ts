import { parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { isCalendarDate } from "@/lib/memberships/dates";

export const attendancePageSize = 20;

export function attendancePage(value?: string | string[]) {
  return typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : 1;
}

export function parseAttendanceFilters(query: DirectorySearchParams) {
  const date = typeof query.date === "string" && (query.date === "recent" || isCalendarDate(query.date))
    ? query.date : query.view === "recent" ? "recent" : "";
  return {
    date, search: parseDirectoryFilters(query).search,
    lookup: parseDirectoryFilters({ q: query.lookup }).search,
    page: attendancePage(query.page),
  };
}

export type AttendanceFilters = ReturnType<typeof parseAttendanceFilters>;

export function attendanceHref(gymId: string, filters?: Partial<AttendanceFilters>) {
  const search = new URLSearchParams();
  if (filters?.date) search.set("date", filters.date);
  if (filters?.search) search.set("q", filters.search);
  if (filters?.lookup) search.set("lookup", filters.lookup);
  if (filters?.page && filters.page > 1) search.set("page", String(filters.page));
  return "/gyms/" + gymId + "/admin/attendance" + (search.size ? "?" + search : "");
}

export function memberAttendanceHref(href: string, membershipPage: number, attendancePage: number) {
  const search = new URLSearchParams();
  if (membershipPage > 1) search.set("membershipPage", String(membershipPage));
  if (attendancePage > 1) search.set("attendancePage", String(attendancePage));
  return href + (search.size ? "?" + search : "") + "#attendance";
}
