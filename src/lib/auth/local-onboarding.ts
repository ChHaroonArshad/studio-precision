import "server-only";

import { configuredOrigin, getSupabasePublicConfig } from "@/lib/supabase/env";

export const tenantVerificationPath = "/auth/verify-tenant";
export const tenantVerificationCookie = "studio-local-invitation-proof";
export const tenantVerificationCookieOptions = {
  httpOnly: true, sameSite: "lax" as const, path: tenantVerificationPath,
};

export function localOnboardingOrigins() {
  if (process.env.NODE_ENV !== "development" || process.env.STUDIO_LOCAL_ONBOARDING !== "1") return null;
  try {
    const app = new URL(configuredOrigin(process.env.APP_ORIGIN, "APP_ORIGIN"));
    const api = new URL(getSupabasePublicConfig().url);
    if (app.protocol !== "http:" || api.protocol !== "http:" ||
      !["127.0.0.1", "localhost"].includes(app.hostname) || api.hostname !== "127.0.0.1") return null;
    return { app: app.origin, api: api.origin };
  } catch {
    return null;
  }
}
