import { NextResponse, type NextRequest } from "next/server";

import { createCookieSupabaseClient } from "@/lib/supabase/session-client";

export async function proxy(request: NextRequest) {
  const authHeaders = new Headers();
  const writtenCookies = new NextResponse();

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

    await supabase.auth.getClaims();
  } catch {
    // Protected routes verify the session independently and handle provider errors.
  }

  const response = NextResponse.next({ request: { headers: request.headers } });
  for (const cookie of writtenCookies.cookies.getAll()) response.cookies.set(cookie);
  for (const [name, value] of authHeaders) response.headers.set(name, value);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/account/:path*", "/update-password", "/gyms/:path*", "/platform/:path*"],
};
