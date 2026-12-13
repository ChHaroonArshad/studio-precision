import { accountEmailChangesEnabled } from "@/lib/auth/email-change";

export function GET() {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!accountEmailChangesEnabled()) return new Response(null, { status: 404, headers });

  // Supabase owns both confirmations. The return discards provider parameters and cannot establish a session.
  return new Response(null, { status: 303, headers: { ...headers, Location: "/profile" } });
}
