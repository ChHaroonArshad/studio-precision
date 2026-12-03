# Phase 22 · Gym branding and installable app

Open **Gym Settings → Gym branding** as an active Gym Admin. The display name here is a signed-in workspace label. The gym name in operations, invitations and financial records comes from the existing Gym Settings workflow. A blank branding field inherits the existing default. The preview uses the same identity and colors as the portals. Save applies the current draft. Reset removes all overrides in one audited change.

Gym Admins can pick Summit, Stride, Orbit, or the default mark. These are bundled symbols. Tenants cannot submit image URLs or files. Phase 18 native Storage still requires authorized upload, playback, signed URL denial, and restricted verifier checks in an isolated Supabase environment. A future custom logo workflow needs a reviewed raster format, detected file type, bounded dimensions and byte size, per-gym quota, private tenant object ownership, and a separate approval step. [Exercise Media readiness](phase-18-exercise-media.md)

## Security and data visibility

- `20261203000800_gym_branding.sql` gives active permanent members, trainers, and Gym Admins column-level reads on their own active gym. Only an authorized Gym Admin can call the write operation for that gym. Contact details are optional and visible to signed-in users of that gym. They stay out of public pages and manifests.
- PostgreSQL enforces the revision and shares the tenant write fence. Each successful save or reset records its gym, actor, revision, action, and timestamp in a private append-only audit. Direct writes, identity changes and cross-gym reads are denied. There is no direct API access to the audit.
- The application and PostgreSQL accept six-digit hex colors with a luminance ceiling of 0.15. This gives at least 4.5:1 against white and the darkest ivory used for branded text. Branding uses two scoped CSS variables and plain text. Status, billing, validation, alerts, and focus tokens remain Studio Precision defaults.
- The account selector and platform operator workspace retain the Studio Precision identity. Gym workspaces resolve the signed-in scope server-side on each request. Loading and access-denied shells show the neutral identity until authorization completes. The browser receives no other tenant’s theme, including during loading, after an account switch, or offline.

## Install, update, and recover a connection

- The manifest defines a single Studio Precision app per origin with `/studio-precision` as its stable ID, `/account` as its start URL, `/` as the scope, and 192/512 pixel local PNGs. Chrome can offer an install prompt. Browser menus may provide their own install or Add to Home Screen route. Existing sign-in and role checks apply every time the installed shortcut opens. Separate gym installs are deferred on the shared host because a browser can retain manifest labels and icons after sign-out.
- The production worker runs only in secure contexts, including trusted localhost for testing. It forwards same-origin GET navigations to the network without using the HTTP cache. A fetch failure returns a generic local offline screen. Auth redirects and access errors pass through. The worker never uses CacheStorage, intercepts no API or RSC requests, and queues no writes. The HTTP server applies private, no-store headers to protected routes. Restored browser history documents are concealed and reloaded to recheck access.
- A connection indicator warns on an already-open page. Open **Reconnect to your account** on the offline screen once connectivity returns. The worker updates through the standard waiting lifecycle. Finish any open work, close every application tab and window, and reopen the app to pick up an update. Browser behavior and install prompts vary by platform. Test actual installs on the client’s supported devices before launch.

## Disposable local verification

```powershell
$env:STUDIO_TEST_POSTGRES_BIN='C:\your-local-postgresql\bin'
$env:STUDIO_PAYMENT_LAB_PORT='3088'
node scripts/payment-lab.mjs --branding --production
```

The lab prints routes for two synthetic gyms and uses a disposable PostgreSQL cluster plus the [synthetic Auth fixture](../tests/auth.integration.test.mjs). Use `billing-admin@example.test` and `billing-member@example.test` for Aster, `other-admin@example.test` and `branding-member-b@example.test` for Birch, and `trainer@example.test` for Aster’s Trainer. The production lab disables the payment simulator. Omit `--production` for editing with the dev server. The worker is disabled in dev.

## Future custom domains

1. Register a normalized, exact hostname in a unique platform-managed mapping, linked to an active gym UUID. Reject wildcard claims, reserved platform names, IP literals, unknown hosts and conflicting claims. Require a random challenge via DNS TXT before approval and verify continued ownership. Keep initiator and approval actions auditable.
2. Resolve tenant identity from trusted ingress host information, never from browser parameters, vanity slugs or unchecked forwarded headers. Reject mismatches between a verified hostname and any requested gym. Keep all the existing membership checks. Keep platform operations on the platform origin.
3. Serve HTTPS only after completing certificate issuance and validation. Automate renewal, alert on expiry and validation failure, and fail closed if the mapping or certificate becomes invalid. Enable host-scoped HSTS after rehearsing rollback. Keep Supabase session cookies host-only, secure and HTTP-only. Use a fresh sign-in on a separate host and allowlist exact Auth callback URLs. Build return links from trusted application config and known relative routes.
4. Suspend access when a gym is suspended. Keep the hostname reserved until ownership and decommissioning are rechecked. Remove stale alias and certificate bindings in the right order and require a new ownership challenge before reassignment. Test stale DNS, callback revocation, and conflicting claims in isolated staging. Use a fixed manifest and icon identity on each verified origin only after validating install and decommission behavior there.

No domain mappings, DNS automation, real certificates, or tenant origins are active in Phase 22.
