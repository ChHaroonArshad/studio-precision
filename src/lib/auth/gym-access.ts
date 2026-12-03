import "server-only";

import { cache } from "react";
import { isGymRole, type GymRole } from "@/config/portals";
import { requireAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth/require-user";

const gymIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GymMembership = {
  gymId: string;
  gymName: string;
  role: GymRole;
};

type MembershipResult =
  | { kind: "ready"; memberships: GymMembership[] }
  | { kind: "unavailable" };

type GymAccess =
  | { kind: "authorized"; membership: GymMembership; userId: string; firstName?: string; supabase: AuthenticatedUser["supabase"] }
  | { kind: "forbidden" }
  | { kind: "unavailable" };

type MembershipRow = {
  gym_id: string;
  user_id: string;
  role: string;
  status: string;
  gyms: { id: string; name: string; status: string };
};

async function readMemberships(user: AuthenticatedUser, gymId?: string): Promise<MembershipResult> {
  try {
    const query = user.supabase
      .from("gym_members")
      .select("gym_id,user_id,role,status,gyms!inner(id,name,status)")
      .eq("user_id", user.id)
      .eq("status", "active")
      .eq("gyms.status", "active");
    const scopedQuery = gymId ? query.eq("gym_id", gymId) : query;

    const { data, error } = await scopedQuery.overrideTypes<MembershipRow[], { merge: false }>();
    if (error || !Array.isArray(data)) return { kind: "unavailable" };

    const memberships: GymMembership[] = [];
    for (const row of data) {
      if (!row || row.user_id !== user.id || row.status !== "active" || !isGymRole(row.role)
        || typeof row.gym_id !== "string" || !gymIdPattern.test(row.gym_id) || (gymId && row.gym_id !== gymId)
        || row.gyms?.id !== row.gym_id || row.gyms.status !== "active"
        || typeof row.gyms.name !== "string" || !row.gyms.name.trim()) {
        return { kind: "unavailable" };
      }
      memberships.push({ gymId: row.gym_id, gymName: row.gyms.name, role: row.role });
    }

    return { kind: "ready", memberships };
  } catch {
    return { kind: "unavailable" };
  }
}

export function resolveActiveGymMemberships(user: AuthenticatedUser) {
  return readMemberships(user);
}

export const requireGymAccess = cache(async (gymId: string): Promise<GymAccess> => {
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated") return user;
  if (!gymIdPattern.test(gymId)) return { kind: "forbidden" };

  const result = await readMemberships(user, gymId.toLowerCase());
  if (result.kind !== "ready") return result;
  const [membership] = result.memberships;
  if (result.memberships.length > 1) return { kind: "unavailable" };
  return membership ? { kind: "authorized", membership, userId: user.id, firstName: user.firstName, supabase: user.supabase } : { kind: "forbidden" };
});

export async function requireGymRole(gymId: string, role: GymRole): Promise<GymAccess> {
  const access = await requireGymAccess(gymId);
  return access.kind === "authorized" && access.membership.role !== role
    ? { kind: "forbidden" }
    : access;
}
