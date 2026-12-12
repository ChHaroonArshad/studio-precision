import "server-only";

import { requireGymRole } from "@/lib/auth/gym-access";
import { z } from "zod";

import { hasAdvancedDirectoryFilters, membersPageSize, type DirectoryFilters } from "./directory-filters";

const memberRow = z.object({
  id: z.uuid().optional(), full_name: z.string(), member_number: z.string(), status: z.enum(["active","archived"]),
  contact_email: z.string().nullable().optional(), contact_phone: z.string().nullable().optional(),
});
export type DirectoryMember = z.infer<typeof memberRow>;
const option = z.object({ id: z.uuid(), name: z.string() });
const directoryResponse = z.object({
  rows: z.array(memberRow.required({ id: true })).max(21),
  plans: z.array(option).max(201), trainers: z.array(option).max(201),
  invalid_selection: z.boolean(), needs_timezone: z.boolean(), supports_contact: z.boolean().optional(),
});
export type DirectoryOptions = { plans: z.infer<typeof option>[]; trainers: z.infer<typeof option>[]; supportsContact: boolean };

export function memberSearchOrFilter(search: string) {
  // Treat input as literal PostgreSQL regex text, then quote it for PostgREST's OR grammar.
  const pattern = search.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  const quoted = '"' + pattern.replace(/["\\]/g, "\\$&") + '"';
  return "full_name.imatch." + quoted + ",member_number.imatch." + quoted;
}

export async function readMembersDirectory(gymId: string, filters: DirectoryFilters, contactLookup = false) {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return access;

  const { membership, supabase } = access;
  if (filters.invalid) return { kind: "invalid-filters", membership, reason: "format" } as const;
  const start = (filters.page - 1) * membersPageSize;
  function readPage(columns: string) {
    let query = supabase.from("members")
      .select(columns)
      .eq("gym_id", membership.gymId);
    if (filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.search) query = query.or(memberSearchOrFilter(filters.search));

    // Member numbers are unique per gym and break ties when names match.
    const sorted = filters.sort === "number" ? query.order("member_number")
      : query.order("full_name", { ascending: filters.sort !== "name-desc" }).order("member_number");
    return sorted.range(start, start + membersPageSize)
      .overrideTypes<DirectoryMember[], { merge: false }>();
  }

  try {
    const { data: advanced, error: advanceError } = await supabase.rpc("admin_member_directory", {
      p_gym: membership.gymId, p_filters: filters, p_page: filters.page,
    });
    if (!advanceError) {
      const parsed = directoryResponse.safeParse(advanced);
      if (!parsed.success) return { kind: "load-failed", membership, grantMissing: false } as const;
      const { rows, plans, trainers, invalid_selection, needs_timezone, supports_contact } = parsed.data;
      const options = { plans, trainers, supportsContact: supports_contact === true };
      if ((filters.contact || contactLookup) && !options.supportsContact) return { kind: "load-failed", membership, grantMissing: true } as const;
      if (invalid_selection || needs_timezone) return {
        kind: "invalid-filters", membership, reason: needs_timezone ? "timezone" : "selection", options,
      } as const;
      return { kind: "ready", membership, members: rows.slice(0, membersPageSize), hasNext: rows.length>membersPageSize,
        profileAccessPending: false, options } as const;
    }
    if (contactLookup || hasAdvancedDirectoryFilters(filters) || !["PGRST202","42883"].includes(advanceError.code ?? "")) {
      return { kind: "load-failed", membership, grantMissing: ["PGRST202","42883","42501"].includes(advanceError.code ?? "") } as const;
    }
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
