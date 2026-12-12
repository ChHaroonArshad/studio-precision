import { NextResponse, type NextRequest } from "next/server";

import { localOnboardingOrigins, tenantVerificationCookie, tenantVerificationCookieOptions } from "@/lib/auth/local-onboarding";
import { invitationProof } from "@/lib/auth/onboarding-model";
import { readAccountUser } from "@/lib/auth/require-user";
import { readVerifiedSession } from "@/lib/auth/session";
import { changedBrowserSession } from "@/lib/supabase/server";
import { createCookieSupabaseClient } from "@/lib/supabase/session-client";

function send(location: string) {
  const response = new NextResponse(null, { status: 303,
    headers: { Location: location, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  response.cookies.set(tenantVerificationCookie, "", { ...tenantVerificationCookieOptions, maxAge: 0 });
  return response;
}

export async function GET(request: NextRequest) {
  if (!localOnboardingOrigins()) return new NextResponse(null, { status: 404 });
  const failure = "/signup/join?verification=failed";
  const code = request.nextUrl.searchParams.get("code");
  const proof = invitationProof.safeParse(request.cookies.get(tenantVerificationCookie)?.value);
  if (!proof.success || !code || code.length > 512 || request.nextUrl.searchParams.getAll("code").length !== 1
    || request.nextUrl.searchParams.has("error") || request.nextUrl.searchParams.has("error_code")) return send(failure);
  try {
    const response = send("/account");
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
    const { data: exchange, error: exchangeError } = await client.auth.exchangeCodeForSession(code);
    if (exchangeError || !exchange.session) return send(failure);
    const account = await readAccountUser(client);
    if (account.kind !== "authenticated" || !account.emailVerified) return send(failure);
    const { data, error } = await client.rpc("finish_tenant_invitation_signup", { p_challenge: proof.data });
    if (error || (data !== "accepted" && data !== "already_accepted")) return send(failure);
    response.cookies.set(changedBrowserSession());
    return response;
  } catch {
    return send(failure);
  }
}
