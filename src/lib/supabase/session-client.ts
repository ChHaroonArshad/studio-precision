import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";

import { getSupabasePublicConfig } from "./env";

export const sessionCookieOptions = {
  httpOnly: true,
  path: "/",
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
};

export function getSessionCookieName(url: string) {
  return `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
}

export function createCookieSupabaseClient(cookies: CookieMethodsServer) {
  const { url, publishableKey } = getSupabasePublicConfig();

  return createServerClient(url, publishableKey, {
    cookieOptions: { ...sessionCookieOptions, name: getSessionCookieName(url) },
    cookies,
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
}
