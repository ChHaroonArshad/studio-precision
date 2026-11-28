import "server-only";

import { requireGymRole } from "@/lib/auth/gym-access";

import { membersPageSize, type DirectoryFilters, type MemberStatus } from "./directory-filters";

export type DirectoryMember = { id?: string; full_name: string; member_number: string; status: MemberStatus };

function quotedSearchPattern(search: string) {
  // Treat input as literal PostgreSQL regex text, then quote it for PostgREST's OR grammar.
  const pattern = search.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  return '"' + pattern.replace(/["\\]/g, "\\$&") + '"';
}

export async function readMembersDirectory(gymId: string, filters: DirectoryFilters) {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return access;

  const { membership, supabase } = access;
  const start = (filters.page - 1) * membersPageSize;
  function readPage(columns: string) {
    let query = supabase.from("members")
      .select(columns)
      .eq("gym_id", membership.gymId);
    if (filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.search) {
      const pattern = quotedSearchPattern(filters.search);
      query = query.or("full_name.imatch." + pattern + ",member_number.imatch." + pattern);
    }

    // Member numbers are unique per gym and break ties when names match.
    return query.order("full_name").order("member_number")
      .range(start, start + membersPageSize)
      .overrideTypes<DirectoryMember[], { merge: false }>();
  }

  try {
    const fields = "full_name,member_number,status";
    const withProfileIds = await readPage("id," + fields);
    const profileAccessPending = withProfileIds.error?.code === "42501";
    // Keep the existing directory usable while the profile column grant is pending.
    const { data, error } = profileAccessPending ? await readPage(fields) : withProfileIds;
    if (error || !data) {
      return { kind: "load-failed", membership, grantMissing: error?.code === "42501" } as const;
    }

    return {
      kind: "ready",
      membership,
      members: data.slice(0, membersPageSize),
      hasNext: data.length > membersPageSize,
      profileAccessPending,
    } as const;
  } catch {
    return { kind: "load-failed", membership, grantMissing: false } as const;
  }
}
