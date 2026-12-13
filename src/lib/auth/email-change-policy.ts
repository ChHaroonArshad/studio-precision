import { validateEmail } from "./form-state";

export const emailChangeReturnPath = "/auth/email-change/return";

export function prepareAccountEmail(value: FormDataEntryValue | null, current: string) {
  const email = typeof value === "string" ? value.trim() : "";
  if (validateEmail(email) || /[\p{C}\s]/u.test(email)) return { error: "Enter a valid new email address." } as const;
  if (email.toLowerCase() === current.toLowerCase()) return { error: "Enter an address different from your current email." } as const;
  return { email } as const;
}

export function emailChangeHasRecentProof(claims: {
  sub?: unknown; role?: unknown; is_anonymous?: unknown; aal?: unknown; amr?: unknown;
}, userId: string, required: unknown, now: number) {
  if ((required !== "aal1" && required !== "aal2") || claims.sub !== userId || claims.role !== "authenticated" || claims.is_anonymous || !Array.isArray(claims.amr)
    || (claims.aal !== "aal1" && claims.aal !== "aal2") || (required === "aal2" && claims.aal !== "aal2")) return false;
  const entries: unknown[] = claims.amr;
  const method = claims.aal === "aal2" ? "totp" : "password";
  const isMethod = (entry: unknown, expected: string): entry is { method: string; timestamp?: unknown } =>
    Boolean(entry && typeof entry === "object" && "method" in entry && entry.method === expected);
  if (entries.some(entry => entry === "recovery" || isMethod(entry, "recovery"))) return false;
  return entries.some(entry => {
    if (!isMethod(entry, method) || typeof entry.timestamp !== "number" || !Number.isSafeInteger(entry.timestamp)) return false;
    const age = now - entry.timestamp;
    return age >= -30 && age <= 600;
  });
}
