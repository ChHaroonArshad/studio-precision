import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

const recoveryLifetimeSeconds = 15 * 60;

type VerifiedSession =
  | { kind: "account"; userId: string; assurance: "aal1" | "aal2" }
  | { kind: "recovery" }
  | { kind: "recovery-expired" }
  | { kind: "missing" }
  | { kind: "unavailable" };

export function isAuthUnavailable(error: { status?: number; name: string }) {
  return error.name === "AuthRetryableFetchError" || error.status === 429 || (error.status ?? 0) >= 500;
}

export async function readVerifiedSession(supabase: SupabaseClient): Promise<VerifiedSession> {
  const { data, error } = await supabase.auth.getClaims();
  if (error) return { kind: isAuthUnavailable(error) ? "unavailable" : "missing" };

  const claims = data?.claims;
  if (!claims?.sub || claims.role !== "authenticated" || claims.is_anonymous) {
    return { kind: "missing" };
  }

  // The recovery method and time are signed by Auth and survive token refresh.
  const recovery = claims.amr?.find((entry) => typeof entry === "string" ? entry === "recovery" : entry?.method === "recovery");
  if (recovery) {
    if (typeof recovery === "string") return { kind: "recovery-expired" };
    const age = Date.now() / 1000 - recovery.timestamp;
    return { kind: age >= -60 && age <= recoveryLifetimeSeconds ? "recovery" : "recovery-expired" };
  }

  return { kind: "account", userId: claims.sub, assurance: claims.aal === "aal2" ? "aal2" : "aal1" };
}
