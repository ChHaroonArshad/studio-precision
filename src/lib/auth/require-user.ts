import "server-only";

import { redirect } from "next/navigation";

import { recoveryExpiredPath } from "@/lib/auth/recovery-url";
import { isAuthUnavailable, readVerifiedSession } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AuthenticatedUser = {
  kind: "authenticated";
  id: string;
  email: string | undefined;
  emailVerified?: boolean;
  assurance: "aal1" | "aal2";
  firstName?: string;
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>;
};

export async function readApplicationAccount(supabase: AuthenticatedUser["supabase"]) {
  try {
    const { data, error } = await supabase.rpc("application_account_available");
    return error || typeof data !== "boolean" ? "unavailable" : data ? "active" : "suspended";
  } catch {
    return "unavailable";
  }
}

export async function readAccountUser(client?: AuthenticatedUser["supabase"]) {
  try {
    const supabase = client ?? await createServerSupabaseClient();
    const session = await readVerifiedSession(supabase);
    if (session.kind !== "account") return session;

    const { data, error } = await supabase.auth.getUser();
    if (error && isAuthUnavailable(error)) return { kind: "unavailable" } as const;
    if (error || !data.user || data.user.id !== session.userId || data.user.is_anonymous) {
      return { kind: "missing" } as const;
    }
    const account = await readApplicationAccount(supabase);
    if (account === "suspended") return { kind: "suspended" } as const;
    if (account === "unavailable") return { kind: "unavailable" } as const;

    const metadata = data.user.user_metadata;
    const names: unknown[] = [metadata?.first_name, metadata?.full_name, metadata?.name];
    const name = names.find((value): value is string => typeof value === "string" && Boolean(value.trim()));
    // Display metadata is used for the greeting only.
    const firstName = name ? Array.from(name.trim().split(/\s+/, 1)[0]).slice(0, 48).join("") : undefined;
    return { kind: "authenticated", id: data.user.id, email: data.user.email, emailVerified: Boolean(data.user.email_confirmed_at), assurance: session.assurance, firstName, supabase } satisfies AuthenticatedUser;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export async function requireAuthenticatedUser() {
  const user = await readAccountUser();
  if (user.kind === "missing") redirect("/login?status=session-required");
  if (user.kind === "suspended") redirect("/login?status=application-suspended");
  if (user.kind === "recovery") redirect("/update-password");
  if (user.kind === "recovery-expired") redirect(recoveryExpiredPath);
  return user;
}
