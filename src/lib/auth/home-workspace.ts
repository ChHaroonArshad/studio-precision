import "server-only";

import { gymPortalHref } from "@/config/portals";
import { readPlatformAccess } from "@/lib/platform/access";
import { resolveActiveGymMemberships } from "./gym-access";
import { readAccountUser, type AuthenticatedUser } from "./require-user";
import { recoveryExpiredPath } from "./recovery-url";

export async function homeWorkspace(supabase: AuthenticatedUser["supabase"]) {
  const user = await readAccountUser(supabase);
  if (user.kind === "missing") return null;
  if (user.kind === "suspended") return "/login?status=application-suspended";
  if (user.kind === "recovery") return "/update-password";
  if (user.kind === "recovery-expired") return recoveryExpiredPath;
  if (user.kind === "unavailable") return "/account";

  const [gyms, platform] = await Promise.all([resolveActiveGymMemberships(user), readPlatformAccess(user)]);
  if (gyms.kind !== "ready" || platform.kind === "unavailable") return "/account";
  // The platform route still requires MFA and rechecks the operator's capabilities.
  if (platform.kind === "ready" || platform.kind === "step_up") return gyms.memberships.length ? "/account" : "/platform";
  const [onlyGym] = gyms.memberships;
  return gyms.memberships.length === 1 ? gymPortalHref(onlyGym.gymId, onlyGym.role) : "/account";
}
