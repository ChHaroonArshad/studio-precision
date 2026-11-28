export const membersPageSize = 20;
export const memberSearchLimit = 200;

export type MemberStatus = "active" | "archived";
export type DirectoryFilters = {
  search: string;
  status: MemberStatus | "all";
  page: number;
};

export type DirectorySearchParams = Record<string, string | string[] | undefined>;

export function parseDirectoryFilters({ q, status, page }: DirectorySearchParams): DirectoryFilters {
  const parsedPage = typeof page === "string" && /^[1-9]\d*$/.test(page) ? Number(page) : 1;
  return {
    search: typeof q === "string" ? Array.from(q.replaceAll("\0", "").trim()).slice(0, memberSearchLimit).join("") : "",
    status: status === "active" || status === "archived" ? status : "all",
    page: Number.isSafeInteger(parsedPage * membersPageSize) ? parsedPage : 1,
  };
}

function withDirectoryFilters(path: string, filters?: DirectoryFilters) {
  if (!filters) return path;

  const params = new URLSearchParams();
  if (filters.search) params.set("q", filters.search);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.size ? path + "?" + params.toString() : path;
}

export function membersDirectoryHref(gymId: string, filters?: DirectoryFilters) {
  return withDirectoryFilters("/gyms/" + gymId + "/admin/members", filters);
}

export function memberProfileHref(gymId: string, memberId: string, filters?: DirectoryFilters) {
  return withDirectoryFilters(membersDirectoryHref(gymId) + "/" + memberId, filters);
}
