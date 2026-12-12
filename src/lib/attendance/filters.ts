import { parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { publicMemberSearch } from "@/lib/members/search-privacy";
import { isCalendarDate } from "@/lib/memberships/dates";

export const attendancePageSize = 20;

export function attendancePage(value?: string | string[]) {
  return typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : 1;
}

export function parseAttendanceFilters(query: DirectorySearchParams): AttendanceFilters {
  const date = typeof query.date === "string" && (query.date === "recent" || isCalendarDate(query.date))
    ? query.date : query.view === "recent" ? "recent" : "";
  return {
    date, search: parseDirectoryFilters(query,true).search,
    lookup: parseDirectoryFilters({ q: query.lookup },true).search,
    candidate: typeof query.member === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(query.member)
      ? query.member.toLowerCase() : undefined,
    page: attendancePage(query.page),
  };
}

export type AttendanceFilters = { date: string; search: string; lookup: string; candidate?: string; page: number };

export function attendanceHref(gymId: string, filters?: Partial<AttendanceFilters>) {
  const search = new URLSearchParams();
  if (filters?.date) search.set("date", filters.date);
  const query = publicMemberSearch(filters?.search ?? "");
  const lookup = publicMemberSearch(filters?.lookup ?? "");
  if (query) search.set("q", query);
  if (lookup) search.set("lookup", lookup);
  if (filters?.candidate) search.set("member", filters.candidate);
  if (filters?.page && filters.page > 1) search.set("page", String(filters.page));
  return "/gyms/" + gymId + "/admin/attendance" + (search.size ? "?" + search : "");
}

export function attendanceExportHref(gymId: string, date: string | null, search: string) {
  const params = new URLSearchParams({ date: date ?? "recent" });
  const query = publicMemberSearch(search);
  if (query) params.set("q", query);
  return "/gyms/" + gymId + "/admin/attendance/export?" + params.toString();
}

export function memberAttendanceHref(href: string, membershipPage: number, attendancePage: number) {
  const search = new URLSearchParams();
  if (membershipPage > 1) search.set("membershipPage", String(membershipPage));
  if (attendancePage > 1) search.set("attendancePage", String(attendancePage));
  return href + (search.size ? "?" + search : "") + "#attendance";
}

export function parsePersonalAttendanceDates(query: DirectorySearchParams) {
  const { from, to, month } = query;
  if (month !== undefined && month !== "") {
    if (typeof month !== "string" || !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith("0000") || from || to) return null;
    const [year, monthNumber] = month.split("-").map(Number);
    const end = new Date(0);
    end.setUTCFullYear(year, monthNumber, 0);
    return { from: month+"-01", to: end.toISOString().slice(0,10), month };
  }
  if ((from === undefined || from === "") && (to === undefined || to === "")) return undefined;
  if (typeof from !== "string" || typeof to !== "string" || !isCalendarDate(from) || !isCalendarDate(to) || from>to) return null;
  return { from, to, month: undefined };
}
