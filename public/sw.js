/* The offline document ships with this worker. No response, asset, or credential is persisted in CacheStorage. */
const offline = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Offline | Studio Precision</title>
<style>
*{box-sizing:border-box} body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f3f0e8;color:#25201c;font:1rem/1.55 system-ui,sans-serif;padding:max(1.5rem,env(safe-area-inset-top)) max(1.5rem,env(safe-area-inset-right)) max(1.5rem,env(safe-area-inset-bottom)) max(1.5rem,env(safe-area-inset-left))}
main{max-width:30rem;width:100%;padding:clamp(1.3rem,6vw,2.5rem);background:#fffefb;border:1px solid #c8bdab;border-radius:1rem;box-shadow:0 12px 32px #25201c0e} .mark{display:grid;place-items:center;width:3rem;height:3rem;background:#293f35;color:white;border-radius:.6rem;font-weight:800;border-bottom:2px solid #b29462} p{color:#625d56} h1{line-height:1.1;letter-spacing:-.03em} a{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 1rem;border-radius:.5rem;background:#293f35;color:white;font-weight:700} a:focus-visible{outline:2px solid #293f35;outline-offset:4px}
</style>
<main><span class="mark" aria-hidden="true">SP</span><p>Studio Precision</p><h1>You’re offline</h1><p>Reconnect to open your workspace. Private records and any unsent work are unavailable offline.</p><a href="/account">Reconnect to your account</a></main></html>`;

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate" || new URL(request.url).origin !== self.location.origin) return;

  // Only failed network navigations receive the generic page. Online redirects and errors pass through unchanged.
  event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(offline, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  })));
});
