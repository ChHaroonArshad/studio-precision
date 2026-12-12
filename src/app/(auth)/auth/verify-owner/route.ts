import { NextResponse, type NextRequest } from "next/server";

import { localOnboardingOrigins } from "@/lib/auth/local-onboarding";
import { readAccountUser } from "@/lib/auth/require-user";
import { readVerifiedSession } from "@/lib/auth/session";
import { changedBrowserSession } from "@/lib/supabase/server";
import { createCookieSupabaseClient } from "@/lib/supabase/session-client";

function send(location: string) {
  return new NextResponse(null, { status: 303,
    headers: { Location: location, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export async function GET(request: NextRequest) {
  if (!localOnboardingOrigins()) return new NextResponse(null, { status: 404 });
  const code = request.nextUrl.searchParams.get("code");
  const failure = "/signup/owner?verification=failed";
  if (!code || code.length > 512 || request.nextUrl.searchParams.getAll("code").length !== 1 ||
    request.nextUrl.searchParams.has("error") || request.nextUrl.searchParams.has("error_code")) return send(failure);
  try {
    const response = send("/signup/owner/setup");
    const client = createCookieSupabaseClient({
      getAll: () => request.cookies.getAll(),
      setAll(updates) {
        for (const { name, value, options } of updates) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
      },
    });
    if ((await readVerifiedSession(client)).kind !== "missing") return send(failure);
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session) return send(failure);
    const account = await readAccountUser(client);
    if (account.kind !== "authenticated" || !account.emailVerified) return send(failure);
    response.cookies.set(changedBrowserSession());
    return response;
  } catch {
    return send(failure);
  }
}
