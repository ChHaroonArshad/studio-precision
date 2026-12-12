"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { requireGymRole } from "@/lib/auth/gym-access";
import { readMembersDirectory } from "@/lib/members/directory";
import { membersDirectoryHref, parseDirectoryFilters, type DirectoryFilters } from "@/lib/members/directory-filters";
import { couldBeContactSearch, privateContactSearch } from "@/lib/members/search-privacy";

type ContactMatch = { id: string; name: string; number: string };
export type ContactSearchState =
  | { kind: "idle" }
  | { kind: "error"; message: string }
  | { kind: "results"; rows: ContactMatch[]; page: number; hasNext: boolean };

export async function applyMemberDirectoryFilters(gymId: string, data: FormData) {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") redirect("/account");
  const query = Object.fromEntries(["q","status","sort","plan","trainer","membership","contact","joinedFrom","joinedTo"]
    .map(key => [key, data.get(key)]).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const href = membersDirectoryHref(access.membership.gymId, parseDirectoryFilters(query,true));
  redirect(query.q && couldBeContactSearch(query.q.trim()) ? href + "#private-member-search" : href);
}

export async function findMemberContacts(gymId: string, filters: DirectoryFilters, attendance: boolean,
  _state: ContactSearchState, data: FormData): Promise<ContactSearchState> {
  // Preserve the authenticated rendering context for progressive form submissions.
  refresh();
  const search = data.getAll("contactSearch");
  const query = search.length === 1 ? privateContactSearch(search[0], attendance) : null;
  if (query === null) return { kind:"error", message:attendance ? "Enter a phone number or at least three digits." : "Enter an email address or at least three phone digits." };
  const rawPage = data.get("contactPage");
  const page = typeof rawPage === "string" && /^[1-9][0-9]{0,3}$/.test(rawPage) ? Number(rawPage) : 1;
  const result = await readMembersDirectory(gymId, attendance ? { search:query, status:"active", page } : { ...filters, search:query, page }, true);
  if (result.kind !== "ready") return { kind:"error", message:result.kind === "invalid-filters"
    ? "Review your directory filters and try again." : "Contact search is temporarily unavailable." };
  const rows = result.members.flatMap(row => row.id ? [{ id:row.id, name:row.full_name, number:row.member_number }] : []);
  return { kind:"results", rows, page, hasNext:result.hasNext };
}
