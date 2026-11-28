import "server-only";

import { requireGymRole } from "@/lib/auth/gym-access";

import type { MemberStatus } from "./directory-filters";

type MemberProfile = {
  id: string;
  gym_id: string;
  full_name: string;
  member_number: string;
  status: MemberStatus;
  created_at: string;
  updated_at: string;
};

const memberIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function readMemberProfile(gymId: string, memberId: unknown) {
  const access = await requireGymRole(gymId, "gym_admin");
  if (access.kind !== "authorized") return access;

  const { membership, supabase } = access;
  if (typeof memberId !== "string" || !memberIdPattern.test(memberId)) {
    return { kind: "missing", membership } as const;
  }

  try {
    const id = memberId.toLowerCase();
    const { data, error } = await supabase.from("members")
      .select("id,gym_id,full_name,member_number,status,created_at,updated_at")
      .eq("gym_id", membership.gymId).eq("id", id).maybeSingle()
      .overrideTypes<MemberProfile, { merge: false }>();
    if (error) return { kind: "load-failed", membership, grantMissing: error.code === "42501" } as const;
    if (!data || data.id !== id || data.gym_id !== membership.gymId) return { kind: "missing", membership } as const;
    return { kind: "ready", membership, member: data, supabase } as const;
  } catch {
    return { kind: "load-failed", membership, grantMissing: false } as const;
  }
}
