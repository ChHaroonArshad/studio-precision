import "server-only";

import { configuredOrigin } from "@/lib/supabase/env";
import { emailChangeReturnPath } from "./email-change-policy";

export function accountEmailChangesEnabled() {
  return process.env.STUDIO_ACCOUNT_EMAIL_CHANGE === "verified-dual-confirmation";
}

export function accountEmailChangeReturnUrl() {
  return new URL(emailChangeReturnPath, configuredOrigin(process.env.APP_ORIGIN, "APP_ORIGIN")).href;
}
