import "server-only";

import { redirect } from "next/navigation";

import { recoveryExpiredPath } from "@/lib/auth/recovery-url";
import { isAuthUnavailable, readVerifiedSession } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AuthenticatedUser = {
  kind: "authenticated";
  id: string;
  email: string | undefined;
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>;
};

async function readAccountUser() {
  try {
    const supabase = await createServerSupabaseClient();
    const session = await readVerifiedSession(supabase);
    if (session.kind !== "account") return session;

    const { data, error } = await supabase.auth.getUser();
    if (error && isAuthUnavailable(error)) return { kind: "unavailable" } as const;
    if (error || !data.user || data.user.id !== session.userId || data.user.is_anonymous) {
      return { kind: "missing" } as const;
    }

    return { kind: "authenticated", id: data.user.id, email: data.user.email, supabase } satisfies AuthenticatedUser;
  } catch {
    return { kind: "unavailable" } as const;
  }
}

export async function requireAuthenticatedUser() {
  const user = await readAccountUser();
  if (user.kind === "missing") redirect("/login?status=session-required");
  if (user.kind === "recovery") redirect("/update-password");
  if (user.kind === "recovery-expired") redirect(recoveryExpiredPath);
  return user;
}
