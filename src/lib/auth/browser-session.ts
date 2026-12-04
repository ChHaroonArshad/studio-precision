// This marker carries no session token or account identifier. The browser uses it only to recheck an open view.
export const browserSessionCookie = "studio-session-change";

export function browserSessionMarker(cookies: string) {
  const prefix = browserSessionCookie + "=";
  return cookies.split(";").map(part => part.trimStart()).find(part => part.startsWith(prefix))?.slice(prefix.length) ?? "";
}
