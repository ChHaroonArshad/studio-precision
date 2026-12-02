import "server-only";

import { configuredOrigin } from "@/lib/supabase/env";

export const recoveryCallbackPath = "/auth/recovery";
export const recoveryExpiredPath = "/login?mode=recovery&status=recovery-expired";

export function getRecoveryRedirectUrl() {
  const value = process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
  return new URL(recoveryCallbackPath, configuredOrigin(value, "APP_ORIGIN")).href;
}
