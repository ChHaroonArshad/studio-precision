export function configuredOrigin(value: string | undefined, variable: string) {
  let url: URL | undefined;
  try {
    if (value?.trim()) url = new URL(value.trim());
  } catch {
    // Treat malformed input like any other invalid configuration.
  }
  const loopback = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash
    || (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) {
    throw new Error(variable + " must be an HTTPS origin or a loopback HTTP origin.");
  }
  return url.origin;
}

export function getSupabasePublicConfig() {
  const url = configuredOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL");
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!publishableKey || !/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(publishableKey))
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key.");

  return { url, publishableKey };
}

export function validateServerEnvironment() {
  const application = configuredOrigin(process.env.APP_ORIGIN, "APP_ORIGIN");
  const { url } = getSupabasePublicConfig();
  if (application.startsWith("https:") && !url.startsWith("https:")) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must use HTTPS for an HTTPS deployment.");
  }
}
