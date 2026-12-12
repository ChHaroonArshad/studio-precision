import { z } from "zod";

import { parseDirectoryFilters, type DirectorySearchParams } from "@/lib/members/directory-filters";
import { isCalendarDate } from "./dates";

export function membershipRegisterSearch(query: DirectorySearchParams) {
  const params = new URLSearchParams();
  const { search, page } = parseDirectoryFilters(query);
  if (search) params.set("q", search);
  if (typeof query.status === "string" && ["current","upcoming","expired","suspended","cancelled"].includes(query.status)) params.set("status", query.status);
  if (query.sort === "expiry") params.set("sort", "expiry");
  const plan = z.uuid().safeParse(query.plan).data;
  if (plan) params.set("plan", plan);
  for (const key of ["from", "to"] as const) {
    const value = query[key];
    if (typeof value === "string" && isCalendarDate(value)) params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  return params.size ? "?" + params : "";
}
