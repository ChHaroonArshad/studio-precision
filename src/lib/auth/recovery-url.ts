import "server-only";

export const recoveryCallbackPath = "/auth/recovery";
export const recoveryExpiredPath = "/login?mode=recovery&status=recovery-expired";

export function getRecoveryRedirectUrl() {
  const configuredOrigin = process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : "");
  const origin = new URL(configuredOrigin);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);

  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash
    || (origin.protocol !== "https:" && !(origin.protocol === "http:" && loopback))) {
    throw new Error("APP_ORIGIN must be a trusted HTTPS origin or a local HTTP origin.");
  }

  return new URL(recoveryCallbackPath, origin).href;
}
