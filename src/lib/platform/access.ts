import "server-only";

import { requireAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth/require-user";
import { dashboardSchema, platformAccessSchema, platformGymDetailSchema, type PlatformDirectory,type PlatformPermission } from "./model";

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

export async function readPlatformDashboard(user: AuthenticatedUser, search: string, page: number, filters:PlatformDirectory) {
  try {
    const reply=await user.supabase.rpc("platform_workspace",{
      p_search:search,p_status:filters.status,p_from:filters.from??null,p_to:filters.to??null,p_sort:filters.sort,p_page:page,
    });
    if(reply.error?.code==="22023") return {kind:"invalid"} as const;
    const canUseLegacy=filters.status==="all"&&filters.sort==="name"&&!filters.from&&!filters.to;
    const result=reply.error&&["PGRST202","42883"].includes(reply.error.code??"")&&canUseLegacy
      ?await user.supabase.rpc("platform_dashboard",{p_search:search,p_page:page},{get:true}):reply;
    const dashboard=!result.error?dashboardSchema.safeParse(result.data).data:undefined;
    return dashboard?{kind:"ready",data:dashboard} as const:{kind:"unavailable"} as const;
  } catch {
    return {kind:"unavailable"} as const;
  }
}

export async function readPlatformGymDetail(user: AuthenticatedUser, gymId: string) {
  try {
    const { data, error } = await user.supabase.rpc("platform_gym_detail", { p_gym: gymId }, { get: true });
    if (error) return { kind: error.code === "42501" ? "denied" : "unavailable" } as const;
    if (data === null) return { kind: "missing" } as const;
    const result = platformGymDetailSchema.safeParse(data);
    return result.success && result.data.id === gymId ? { kind: "ready", gym: result.data } as const
      : { kind: "unavailable" } as const;
  } catch {
    return { kind: "unavailable" } as const;
  }
}
