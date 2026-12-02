import "server-only";

import { requireAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth/require-user";
import { dashboardSchema, platformAccessSchema, type PlatformPermission } from "./model";

export async function readPlatformAccess(user: AuthenticatedUser) {
  try {
    const { data, error } = await user.supabase.rpc("platform_access", {}, { get: true });
    if (error?.code === "PGRST202" || error?.code === "42883") return { kind: "pending" } as const;
    if (error) return { kind: "unavailable" } as const;
    const parsed = platformAccessSchema.safeParse(data);
    if (!parsed.success) return { kind: "unavailable" } as const;
    if (parsed.data.kind === "ready" && user.assurance !== "aal2") return { kind: "step_up" } as const;
    return parsed.data;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export async function requirePlatformPermission(permission: PlatformPermission) {
  const user = await requireAuthenticatedUser();
  if (user.kind !== "authenticated") return null;
  const access = await readPlatformAccess(user);
  return access.kind === "ready" && access.permissions.includes(permission) ? user : null;
}

export async function readPlatformDashboard(user: AuthenticatedUser, search: string, page: number) {
  try {
    const { data, error } = await user.supabase.rpc("platform_dashboard", { p_search: search, p_page: page }, { get: true });
    return error ? null : dashboardSchema.safeParse(data).data ?? null;
  } catch {
    return null;
  }
}
