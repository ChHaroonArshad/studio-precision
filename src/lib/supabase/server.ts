import "server-only";

import { cookies } from "next/headers";

import { getSupabasePublicConfig } from "./env";
import { createCookieSupabaseClient, getSessionCookieName, sessionCookieOptions } from "./session-client";

export async function createServerSupabaseClient({ writable = false } = {}) {
  const cookieStore = await cookies();

  return createCookieSupabaseClient({
    getAll: () => cookieStore.getAll(),
    setAll(updates) {
      // Proxy handles refresh writes before Server Components render.
      if (!writable) return;
      for (const { name, value, options } of updates) {
        cookieStore.set(name, value, options);
      }
    },
  });
}

export async function clearServerAuthCookies() {
  const { url } = getSupabasePublicConfig();
  const baseName = getSessionCookieName(url);
  const cookieStore = await cookies();

  for (const { name } of cookieStore.getAll()) {
    if (name === baseName || name.startsWith(`${baseName}.`) || name === `${baseName}-code-verifier`) {
      cookieStore.set(name, "", { ...sessionCookieOptions, maxAge: 0 });
    }
  }
}
