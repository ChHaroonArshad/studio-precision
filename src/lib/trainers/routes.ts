import { isCalendarDate } from "@/lib/memberships/dates";

export const trainerPageSize = 20;

export function trainerPage(value?: string | string[]) {
  return typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : 1;
}

export function trainerSearch(value?: string | string[]) {
  return typeof value === "string" ? Array.from(value.replaceAll("\0", "").trim()).slice(0, 200).join("") : "";
}

export function trainerRosterHref(gymId: string) {
  return `/gyms/${gymId}/admin/trainers`;
}

export function trainerDetailsHref(gymId: string, trainerId: string) {
  return `${trainerRosterHref(gymId)}/${trainerId}`;
}

export function trainerMemberHref(gymId: string, memberId: string) {
  return `/gyms/${gymId}/trainer/members/${memberId}`;
}

export function trainerListingHref(path: string, options: { page?: number; search?: string; history?: boolean; month?: string } = {}) {
  const params = new URLSearchParams();
  if (options.page && options.page > 1) params.set("page", String(options.page));
  if (options.search) params.set("q", options.search);
  if (options.history) params.set("history", "1");
  if (options.month) params.set("month", options.month.slice(0, 7));
  return params.size ? `${path}?${params}` : path;
}

export function trainerWorkloadMonth(value?: string | string[]) {
  const start = typeof value === "string" ? value + "-01" : "";
  return isCalendarDate(start) && start >= "0002-01-01" && start <= "9998-12-01" ? start : undefined;
}

export function trainerLabel(name: string | null, id: string) {
  return name || `Trainer · ${id.slice(-6).toUpperCase()}`;
}
