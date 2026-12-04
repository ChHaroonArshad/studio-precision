import { NextResponse, type NextRequest } from "next/server";

import { recoveryExpiredPath } from "@/lib/auth/recovery-url";
import { readVerifiedSession } from "@/lib/auth/session";
import { changedBrowserSession } from "@/lib/supabase/server";
import { createCookieSupabaseClient } from "@/lib/supabase/session-client";

function recoveryRedirect(location: string) {
  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: location,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (!code || request.nextUrl.searchParams.has("error") || request.nextUrl.searchParams.has("error_code")) {
    return recoveryRedirect(recoveryExpiredPath);
  }

  const response = recoveryRedirect("/update-password");

  try {
    const supabase = createCookieSupabaseClient({
      getAll: () => request.cookies.getAll(),
      setAll(updates) {
        for (const { name, value, options } of updates) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
      },
    });
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.session && (await readVerifiedSession(supabase)).kind === "recovery") {
      response.cookies.set(changedBrowserSession());
      return response;
    }
  } catch {
    // Discard staged cookies unless both the exchange and recovery checks succeed.
  }

  return recoveryRedirect(recoveryExpiredPath);
}
