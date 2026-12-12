import { NextResponse, type NextRequest } from "next/server";

import { homeWorkspace } from "@/lib/auth/home-workspace";
import { couldBeContactSearch } from "@/lib/members/search-privacy";
import { configuredOrigin } from "@/lib/supabase/env";
import { createCookieSupabaseClient } from "@/lib/supabase/session-client";

export async function proxy(request: NextRequest) {
  const authHeaders = new Headers();
  const writtenCookies = new NextResponse();
  let destination: URL | null = null;
  const { pathname, searchParams } = request.nextUrl;
  const legacyContact = (request.method === "GET" || request.method === "HEAD")
    && /^\/gyms\/[a-f0-9-]+\/admin\/(?:members(?:\/[^/]+)?|attendance(?:\/export)?)\/?$/i.test(pathname)
    && ["q","lookup"].filter(key => searchParams.getAll(key).some(text => couldBeContactSearch(text.trim())));
  if (legacyContact && legacyContact.length > 0) {
    const clean = request.nextUrl.clone();
    for (const key of legacyContact) clean.searchParams.delete(key);
    const response = NextResponse.redirect(clean);
    response.headers.set("Cache-Control","private, no-store");
    response.headers.set("Referrer-Policy","no-referrer");
    return response;
  }

  try {
    const supabase = createCookieSupabaseClient({
      getAll: () => request.cookies.getAll(),
      setAll(updates, headers) {
        for (const { name, value, options } of updates) {
          request.cookies.set(name, value);
          writtenCookies.cookies.set(name, value, options);
        }
        for (const [name, value] of Object.entries(headers)) authHeaders.set(name, value);
      },
    });

    if (request.nextUrl.pathname === "/") {
      if (request.method === "GET" || request.method === "HEAD") {
        const path = await homeWorkspace(supabase);
        if (path) destination = new URL(path, configuredOrigin(process.env.APP_ORIGIN, "APP_ORIGIN"));
      }
    } else await supabase.auth.getClaims();
  } catch {
    // Protected routes verify the session independently and handle provider errors.
  }

  const response = destination
    ? NextResponse.redirect(destination)
    : NextResponse.next({ request: { headers: request.headers } });
  for (const cookie of writtenCookies.cookies.getAll()) response.cookies.set(cookie);
  for (const [name, value] of authHeaders) response.headers.set(name, value);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/", "/account/:path*", "/profile", "/update-password", "/gyms/:path*", "/platform/:path*"],
};
