import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const userId = "e4063371-14ab-46b4-b44c-68ff75676a14";
const accountEmail = "studio-auth@example.test";
const fixturePassword = "Example-test-1234";
const expiredPath = "/login?mode=recovery&status=recovery-expired";
const project = fileURLToPath(new URL("../", import.meta.url));
const gymA = { id: "8ff94605-e24a-4331-aa01-028ec16f6650", name: "Aster Studio", status: "active" };
const gymB = { id: "c357451d-846d-455d-91f0-5bc312b86ef8", name: "Birch Studio", status: "active" };
const suspendedGym = { id: "0e6d819e-070f-4dc6-9f29-1a1350a9304d", name: "Closed Studio", status: "suspended" };
const emptyGym = { id: "6d313849-840f-4c57-b71d-74a1c3fe8550", name: "Empty Studio", status: "active" };
const initialDirectoryRows = [
  ...Array.from({ length: 23 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, "0");
    return { gym_id: gymA.id, full_name: "Member " + suffix, member_number: "DIR-" + suffix, status: "active" };
  }),
  { gym_id: gymA.id, full_name: '"Quoted, (QA)* \\ Member', member_number: "DIR-QUOTE", status: "active" },
  { gym_id: gymA.id, full_name: "Taylor Archive", member_number: "DIR-ARCHIVE", status: "archived" },
  { gym_id: gymB.id, full_name: "Other gym fixture", member_number: "DIR-B", status: "active" },
];

function tenantEmail(name) {
  return name + "@example.test";
}

function portal(gym, role) {
  return "/gyms/" + gym.id + "/" + role;
}

function directory(gym) {
  return portal(gym, "admin") + "/members";
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function fakeAuth() {
  const accessTokens = new Map();
  const refreshTokens = new Map();
  const challenges = new Map();
  const counts = { login: 0, refresh: 0, update: 0, logout: 0, membership: 0, members: 0, memberInserts: 0 };
  const directoryRows = structuredClone(initialDirectoryRows);
  const tenantFixtures = new Map();
  function tenant(name, memberships, metadata = {}, isAnonymous = false) {
    const id = randomUUID();
    tenantFixtures.set(tenantEmail(name), { id, metadata, isAnonymous, rows: memberships.map(([gym, role, status = "active"]) =>
      ({ gym_id: gym.id, user_id: id, role, status, gyms: gym })) });
  }
  tenant("gym-admin", [[gymA, "gym_admin"]]);
  tenant("trainer", [[gymA, "trainer"]], { role: "gym_admin" });
  tenant("member", [[gymA, "member"]]);
  tenant("other-admin", [[gymB, "gym_admin"]]);
  tenant("revoked-member", [[gymA, "member", "revoked"]]);
  tenant("suspended-admin", [[suspendedGym, "gym_admin"]]);
  tenant("multiple", [[gymA, "gym_admin"], [gymB, "trainer"]]);
  tenant("unassigned", [], { role: "super_admin" });
  tenant("anonymous-auth", [[gymA, "gym_admin"]], {}, true);
  tenant("permissions-missing", []);
  tenant("tables-missing", []);
  tenant("directory-admin", [[gymA, "gym_admin"]]);
  tenant("directory-empty", [[emptyGym, "gym_admin"]]);
  tenant("directory-grant-missing", [[gymA, "gym_admin"]]);
  tenant("directory-error", [[gymA, "gym_admin"]]);
  tenant("directory-revoked", [[gymA, "gym_admin", "revoked"]]);
  tenant("directory-write-pending", [[gymA, "gym_admin"]]);
  tenant("directory-write-revocable", [[gymA, "gym_admin"]]);
  tenant("directory-write-suspendable", [[gymA, "gym_admin"]]);
  let password = fixturePassword;
  const directoryRequests = [];
  const memberPayloads = [];
  let recoveryLink;
  let origin;

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

  function session(identity, method, { expired = false, oldProof = false } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const fixture = tenantFixtures.get(identity);
    const user = { id: fixture?.id ?? userId, email: identity, aud: "authenticated", role: "authenticated",
      is_anonymous: fixture?.isAnonymous ?? false, app_metadata: {}, user_metadata: fixture?.metadata ?? {}, created_at: "2026-01-01T00:00:00Z" };
    const proof = { method, timestamp: now - (oldProof ? 1200 : 0) };
    const expiresAt = now + (expired ? -30 : 3600);
    const claims = { iss: origin + "/auth/v1", aud: "authenticated", role: "authenticated",
      exp: expiresAt, iat: now - (expired ? 3630 : 0), sub: user.id, session_id: randomUUID(),
      is_anonymous: user.is_anonymous, amr: [proof], user_metadata: user.user_metadata };
    const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode(claims);
    const access = unsigned + "." + createHmac("sha256", "loopback-fixture").update(unsigned).digest("base64url");
    const refresh = randomUUID();
    const auth = { user, access, refresh };
    accessTokens.set(access, auth);
    refreshTokens.set(refresh, auth);
    return { access_token: access, refresh_token: refresh, token_type: "bearer",
      expires_in: expiresAt - now, expires_at: expiresAt, user };
  }

  const server = createServer(async (request, response) => {
    const uri = new URL(request.url, origin);
    const send = (status, body) => {
      response.writeHead(status, { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" });
      response.end(JSON.stringify(body));
    };
    const fail = (status, code) => send(status, { code, message: code });
    const raw = await Array.fromAsync(request);
    const body = raw.length ? JSON.parse(Buffer.concat(raw).toString()) : {};
    const grant = uri.searchParams.get("grant_type");
    const auth = accessTokens.get(request.headers.authorization?.slice("Bearer ".length));

    if (uri.pathname === "/auth/v1/token" && grant === "password") {
      counts.login++;
      if (body.email === "offline@example.test") return fail(502, "unexpected_failure");
      if (body.email === "limited@example.test") return fail(429, "over_request_rate_limit");
      const passwordAccount = [accountEmail, "expired@example.test", "revoked@example.test"].includes(body.email);
      const tenantAccount = tenantFixtures.has(body.email);
      if ((!passwordAccount && !tenantAccount) || body.password !== (tenantAccount ? fixturePassword : password)) {
        return fail(400, "invalid_credentials");
      }
      const signedIn = session(body.email, "password", { expired: passwordAccount && body.email !== accountEmail });
      if (body.email === "revoked@example.test") refreshTokens.delete(signedIn.refresh_token);
      return send(200, signedIn);
    }

    if (uri.pathname === "/auth/v1/token" && grant === "refresh_token") {
      counts.refresh++;
      const previous = refreshTokens.get(body.refresh_token);
      if (!previous) return fail(400, "refresh_token_not_found");
      refreshTokens.delete(body.refresh_token);
      accessTokens.delete(previous.access);
      return send(200, session(previous.user.email, "password"));
    }

    if (uri.pathname === "/auth/v1/recover" && request.method === "POST") {
      recoveryLink = uri.searchParams.get("redirect_to");
      if (body.email !== accountEmail) return fail(404, "user_not_found");
      challenges.set("valid-code", body.code_challenge);
      challenges.set("old-proof", body.code_challenge);
      challenges.set("ordinary-code", body.code_challenge);
      return send(200, {});
    }

    if (uri.pathname === "/auth/v1/token" && grant === "pkce") {
      const challenge = createHash("sha256").update(body.code_verifier ?? "").digest("base64url");
      if (challenges.get(body.auth_code) !== challenge) return fail(400, "bad_code_verifier");
      challenges.delete(body.auth_code);
      return send(200, session(accountEmail, body.auth_code === "ordinary-code" ? "password" : "recovery",
        { oldProof: body.auth_code === "old-proof" }));
    }

    if (uri.pathname === "/auth/v1/user" && request.method === "GET") {
      return auth ? send(200, auth.user) : fail(401, "bad_jwt");
    }

    if (uri.pathname === "/auth/v1/user" && request.method === "PUT") {
      if (!auth) return fail(401, "bad_jwt");
      counts.update++;
      if (body.password === password) return fail(422, "same_password");
      password = body.password;
      return send(200, auth.user);
    }

    if (uri.pathname === "/auth/v1/logout" && request.method === "POST") {
      if (!auth) return fail(401, "session_not_found");
      counts.logout++;
      accessTokens.delete(auth.access);
      refreshTokens.delete(auth.refresh);
      return send(200, {});
    }

    if (uri.pathname === "/rest/v1/gym_members" && request.method === "GET") {
      counts.membership++;
      if (!auth) return fail(401, "bad_jwt");
      const filters = uri.searchParams;
      if (filters.get("user_id") !== "eq." + auth.user.id || filters.get("status") !== "eq.active"
        || filters.get("gyms.status") !== "eq.active"
        || filters.get("select") !== "gym_id,user_id,role,status,gyms!inner(id,name,status)") {
        return fail(400, "incorrect_membership_projection");
      }
      if (auth.user.email === tenantEmail("permissions-missing")) {
        return send(403, { code: "42501", message: "private fixture grant error" });
      }
      if (auth.user.email === tenantEmail("tables-missing")) {
        return send(404, { code: "PGRST205", message: "private fixture missing table" });
      }
      const target = filters.get("gym_id");
      const rows = tenantFixtures.get(auth.user.email)?.rows ?? [];
      // Include another user's rows so the requested identity filter must narrow the result.
      const otherRows = tenantFixtures.get(tenantEmail("other-admin")).rows;
      return send(200, [...new Set([...rows, ...otherRows])].filter((row) =>
        filters.get("user_id") === "eq." + row.user_id && row.status === "active" && row.gyms.status === "active"
        && (!target || target === "eq." + row.gym_id)));
    }

    if (uri.pathname === "/rest/v1/members" && request.method === "POST") {
      counts.memberInserts++;
      memberPayloads.push(body);
      const fixture = tenantFixtures.get(auth?.user.email);
      if (!fixture?.rows.some((row) => row.gym_id === body.gym_id && row.role === "gym_admin"
        && row.status === "active" && row.gyms.status === "active")) return fail(403, "42501");
      if (uri.searchParams.has("select") || request.headers.prefer?.includes("return=representation")) {
        return send(403, { code: "42501", message: "PostgREST's write representation requires the primary key" });
      }
      if (!request.headers.prefer?.includes("missing=default")
        || Object.keys(body).sort().join(",") !== "full_name,gym_id,member_number") return fail(400, "unexpected_insert_fields");
      if (auth.user.email === tenantEmail("directory-write-pending")) {
        return send(403, { code: "42501", message: "private fixture write-grant detail" });
      }
      if (directoryRows.some((row) => row.gym_id === body.gym_id && row.member_number === body.member_number)) {
        return send(409, { code: "23505", message: "private fixture constraint detail" });
      }
      const { full_name, member_number, gym_id } = body;
      directoryRows.push({ full_name, member_number, gym_id, status: "active" });
      response.writeHead(201);
      return response.end();
    }

    if (uri.pathname === "/rest/v1/members" && request.method === "GET") {
      counts.members++;
      const params = uri.searchParams;
      directoryRequests.push(Object.fromEntries(params));
      const gymId = params.get("gym_id")?.split("eq.")[1];
      const fixture = tenantFixtures.get(auth?.user.email);
      if (!auth || !fixture?.rows.some(row => row.gym_id === gymId && row.role === "gym_admin"
        && row.status === "active" && row.gyms.status === "active")) return fail(403, "42501");
      if (auth.user.email === tenantEmail("directory-grant-missing")) {
        return send(403, { code: "42501", message: "private members grant detail" });
      }
      if (auth.user.email === tenantEmail("directory-error")) {
        return send(500, { code: "fixture_outage", message: "private members provider detail" });
      }
      const offset = Number(params.get("offset"));
      if (params.get("select") !== "full_name,member_number,status"
        || params.get("order") !== "full_name.asc,member_number.asc"
        || params.get("limit") !== "21" || !params.has("offset") || !Number.isSafeInteger(offset) || offset < 0) {
        return fail(400, "unexpected_directory_projection");
      }
      const status = params.get("status")?.split("eq.")[1];
      const rawSearch = params.get("or");
      const quoted = rawSearch && /^\(full_name\.imatch\."((?:[^"\\]|\\.)*)",member_number\.imatch\."\1"\)$/.exec(rawSearch);
      if (rawSearch && !quoted) return fail(400, "unsafe_search_grammar");
      const search = quoted && new RegExp(quoted[1].replace(/\\(.)/g, "$1"), "iu");
      return send(200, directoryRows.filter((row) => row.gym_id === gymId && (!status || row.status === status)
        && (!search || search.test(row.full_name) || search.test(row.member_number)))
        .sort((a, b) => a.full_name.localeCompare(b.full_name) || a.member_number.localeCompare(b.member_number))
        .slice(offset, offset + 21)
        .map(({ full_name, member_number, status }) => ({ full_name, member_number, status })));
    }

    fail(404, "unexpected_test_endpoint");
  });
  origin = "http://127.0.0.1:" + await listen(server);
  return { server, origin, counts, directoryRequests, directoryRows, memberPayloads, get recoveryLink() { return recoveryLink; },
    revoke(name) { tenantFixtures.get(tenantEmail(name)).rows[0].status = "revoked"; },
    suspend(name) {
      const membership = tenantFixtures.get(tenantEmail(name)).rows[0];
      membership.gyms = { ...membership.gyms, status: "suspended" };
    } };
}

function browser(origin) {
  const cookies = new Map();
  return {
    async request(path, form) {
      const headers = { Cookie: [...cookies].map(([name, value]) => name + "=" + value).join("; ") };
      if (form) headers.Origin = origin;
      const response = await fetch(new URL(path, origin), { method: form ? "POST" : "GET", headers,
        body: form, redirect: "manual", signal: AbortSignal.timeout(45000) });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.slice(0, cookie.indexOf(";"));
        const separator = pair.indexOf("=");
        if (/max-age=0/i.test(cookie)) cookies.delete(pair.slice(0, separator));
        else cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
      }
      return { body: await response.text(), headers: response.headers, status: response.status };
    },
  };
}

function decodeAttribute(value = "") {
  return value.replace(/&(?:amp|quot|lt|gt|#x27);/g, (part) =>
    ({ "&amp;": "&", "&quot;": '"', "&lt;": "<", "&gt;": ">", "&#x27;": "'" })[part]);
}

function formData(page, fields) {
  const form = [...page.body.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)]
    .map((match) => match[1])
    .find((content) => Object.keys(fields).every((name) => content.includes('name="' + name + '"')));
  assert.ok(form, "Expected a rendered form");
  const data = new FormData();
  for (const input of form.matchAll(/<input\b[^>]*>/g)) {
    const attrs = Object.fromEntries([...input[0].matchAll(/([\w-]+)="([^"]*)"/g)]
      .map((entry) => [entry[1], decodeAttribute(entry[2])]));
    if (attrs.name?.startsWith("$ACTION_")) data.append(attrs.name, attrs.value ?? "");
  }
  assert.ok([...data.keys()].some((name) => /^\$ACTION_(ID|REF)_/.test(name)), "Expected a Server Action");
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function assertRedirect(result, path) {
  const location = result.headers.get("location");
  if (location) assert.equal(new URL(location, "http://127.0.0.1").pathname + new URL(location, "http://127.0.0.1").search, path);
  else assert.ok(result.body.includes("NEXT_REDIRECT") && decodeAttribute(result.body).includes(path),
    "Expected a server-rendered redirect to " + path);
}

test("Studio Precision authentication and authorization through Next.js and Supabase SSR", { timeout: 360000 }, async (t) => {
  const auth = await fakeAuth();
  t.after(() => auth.server.close());
  const portProbe = createServer();
  const port = await listen(portProbe);
  const origin = "http://127.0.0.1:" + port;
  await new Promise((resolve) => portProbe.close(resolve));

  // An isolated checkout keeps the running development server and its environment untouched.
  const workspace = await mkdtemp(join(tmpdir(), "studio-auth-integration-"));
  const nodeModules = join(workspace, "node_modules");
  let linked = false;
  let app;
  t.after(async () => {
    if (app && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, "exit");
      app.kill();
      await exited;
    }
    if (linked) await unlink(nodeModules);
    if (dirname(workspace) === dirname(join(tmpdir(), "studio-auth-integration-"))) {
      await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
  await Promise.all(["src", "public", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts"].map((file) =>
    cp(join(project, file), join(workspace, file), { recursive: true })));
  await symlink(join(project, "node_modules"), nodeModules, process.platform === "win32" ? "junction" : "dir");
  linked = true;
  const fonts = join(workspace, "auth-test-fonts.cjs");
  await writeFile(fonts, `
    module.exports = new Proxy({}, {
      get(_target, url) {
        const family = new URL(url).searchParams.get("family").split(":")[0];
        return "@font-face { font-family: '" + family + "'; src: local(Arial); }";
      },
    });
  `);

  app = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: workspace,
    env: { ...process.env, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", APP_ORIGIN: origin,
      NEXT_FONT_GOOGLE_MOCKED_RESPONSES: fonts,
      NEXT_PUBLIC_SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_loopback_test" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let appLog = "";
  for (const stream of [app.stdout, app.stderr]) {
    stream.on("data", (chunk) => { appLog = (appLog + chunk.toString()).slice(-12000); });
  }
  for (let attempt = 0; ; attempt++) {
    if (app.exitCode !== null || attempt === 120) assert.fail(appLog || "Next.js did not start");
    let response;
    try {
      response = await fetch(origin + "/login", { signal: AbortSignal.timeout(15000) });
      await response.text();
    } catch {
      await delay(250);
      continue;
    }
    assert.equal(response.status, 200, appLog);
    break;
  }

  await t.test("requires a verified session and leaves the dashboard and access request available", async () => {
    const fresh = browser(origin);
    assertRedirect(await fresh.request("/account"), "/login?status=session-required");
    assertRedirect(await fresh.request("/update-password"), expiredPath);
    const dashboard = await fresh.request("/");
    assert.equal(dashboard.status, 200);
    assert.ok(dashboard.body.includes("Preview data") && dashboard.body.includes("Good morning,"));
    const signup = await fresh.request("/signup");
    assert.equal(signup.status, 200);
    assert.ok(signup.body.includes("Onboarding preview"));
  });

  await t.test("validates credentials, sets private cookies, and signs out", async () => {
    const visitor = browser(origin);
    const login = await visitor.request("/login");
    const submit = (email, password) => visitor.request("/login", formData(login, { email, password }));
    const before = auth.counts.login;
    assert.match((await submit("bad-email", "")).body, /Enter a valid email address/);
    assert.equal(auth.counts.login, before);
    const invalid = await submit(accountEmail, "wrong");
    assert.match(invalid.body, /couldn.t sign you in with that email and password/);
    assert.equal(invalid.headers.getSetCookie().length, 0);
    assert.match((await submit("limited@example.test", "wrong")).body, /Too many sign-in attempts/);
    assert.match((await submit("offline@example.test", "wrong")).body, /temporarily unavailable/);
    const signedIn = await submit(accountEmail, "Example-test-1234");
    assertRedirect(signedIn, "/account");
    assert.ok(signedIn.headers.getSetCookie().some((cookie) => /auth-token.*httponly.*samesite=lax/i.test(cookie)));

    const account = await visitor.request("/account");
    assert.match(account.body, /You.re signed in/);
    assert.match(account.body, /studio-auth@example\.test/);
    assert.match(account.headers.get("cache-control"), /private|no-store/);
    assertRedirect(await visitor.request("/update-password"), expiredPath);
    const signedOut = await visitor.request("/account", formData(account, {}));
    assertRedirect(signedOut, "/login?status=signed-out");
    assert.equal(auth.counts.logout, 1);
    assertRedirect(await visitor.request("/account"), "/login?status=session-required");
  });

  await t.test("refreshes an expired token and forwards the replacement cookie", async () => {
    const visitor = browser(origin);
    const login = await visitor.request("/login");
    const count = auth.counts.refresh;
    assertRedirect(await visitor.request("/login", formData(login, {
      email: "expired@example.test", password: "Example-test-1234",
    })), "/account");
    const account = await visitor.request("/account");
    assert.match(account.body, /expired@example\.test/);
    assert.ok(account.headers.getSetCookie().some((cookie) => /auth-token/.test(cookie)));
    assert.equal(auth.counts.refresh, count + 1);
    assert.match((await visitor.request("/account")).body, /You.re signed in/);
    assert.equal(auth.counts.refresh, count + 1);

    const revoked = browser(origin);
    assertRedirect(await revoked.request("/login", formData(login, {
      email: "revoked@example.test", password: "Example-test-1234",
    })), "/account");
    const sessionEnded = await revoked.request("/account");
    assertRedirect(sessionEnded, "/login?status=session-required");
    assert.doesNotMatch(sessionEnded.body, /revoked@example\.test/);
  });

  await t.test("requests a private recovery link, checks PKCE and purpose, and resets the password", async () => {
    const recoveryPath = "/login?mode=recovery";
    const requester = browser(origin);
    const page = await requester.request(recoveryPath);
    const submitRecovery = (visitor, email) => visitor.request(recoveryPath, formData(page, { email }));
    const unknown = await submitRecovery(browser(origin), "unknown@example.test");
    assert.match(unknown.body, /If an account exists for that address/);
    const requested = await submitRecovery(requester, accountEmail);
    assert.match(requested.body, /If an account exists for that address/);
    assert.equal(auth.recoveryLink, origin + "/auth/recovery");
    assert.ok(requested.headers.getSetCookie().some((cookie) => /code-verifier.*httponly/i.test(cookie)));

    assertRedirect(await browser(origin).request("/auth/recovery?code=valid-code"), expiredPath);
    assertRedirect(await requester.request("/auth/recovery?code=invalid"), expiredPath);
    const ordinary = await requester.request("/auth/recovery?code=ordinary-code");
    assertRedirect(ordinary, expiredPath);
    assert.equal(ordinary.headers.getSetCookie().length, 0);
    assertRedirect(await requester.request("/auth/recovery?code=old-proof"), expiredPath);
    assertRedirect(await requester.request("/auth/recovery?code=valid-code&next=https://outside.example"), "/update-password");
    assertRedirect(await requester.request("/account"), "/update-password");

    const update = await requester.request("/update-password");
    assert.match(update.body, /Choose a new password/);
    const newPassword = "Different-test-5678";
    const matching = formData(update, { password: newPassword, confirmation: newPassword });
    const old = "Example-test-1234";
    const signedIn = browser(origin);
    const login = await signedIn.request("/login");
    await signedIn.request("/login", formData(login, { email: accountEmail, password: old }));
    const rejected = await signedIn.request("/update-password", matching);
    if (rejected.headers.has("location")) assertRedirect(rejected, expiredPath);
    else assert.match(rejected.body, /recovery session is no longer valid|NEXT_REDIRECT/);
    assert.equal(auth.counts.update, 0);
    assert.match((await requester.request("/update-password", formData(update, { password: "short", confirmation: "different" }))).body,
      /Use at least 8 characters/);
    assert.equal(auth.counts.update, 0);
    assertRedirect(await requester.request("/update-password", matching), "/login?status=password-updated");
    assert.equal(auth.counts.update, 1);
    assertRedirect(await requester.request("/auth/recovery?code=valid-code"), expiredPath);
    assertRedirect(await requester.request("/account"), "/login?status=session-required");
    assert.match((await requester.request("/login", formData(login, { email: accountEmail, password: old }))).body, /couldn.t sign you in/);
    assertRedirect(await requester.request("/login", formData(login, { email: accountEmail, password: newPassword })), "/account");
  });

  async function signInTenant(name) {
    const visitor = browser(origin);
    const login = await visitor.request("/login");
    assertRedirect(await visitor.request("/login", formData(login, {
      email: tenantEmail(name), password: fixturePassword,
    })), "/account");
    return visitor;
  }

  function assertDenied(result, inaccessibleGym) {
    assert.ok(result.body.includes("Workspace access denied"));
    assert.ok(!result.body.includes(inaccessibleGym.name));
    assert.ok(!result.body.includes('id="role-heading"'));
  }

  function assertPortal(result, gym, role) {
    assert.equal(result.status, 200);
    assert.ok(result.body.includes(gym.name));
    assert.ok(result.body.includes('id="role-heading">' + role + "</h1>"));
    assert.ok(result.body.includes(">Sign out</button>"));
  }

  await t.test("protects direct portal requests and permits the active Gym Admin role", async () => {
    const before = auth.counts.membership;
    assertRedirect(await browser(origin).request(portal(gymA, "admin")), "/login?status=session-required");
    assert.equal(auth.counts.membership, before);

    const admin = await signInTenant("gym-admin");
    const account = await admin.request("/account");
    assert.ok(account.body.includes("Your workspace"));
    assert.ok(account.body.includes('href="' + portal(gymA, "admin") + '"'));
    assert.ok(!account.body.includes(gymB.name));
    assertPortal(await admin.request(portal(gymA, "admin")), gymA, "Gym Admin");
    assertDenied(await admin.request(portal(gymB, "admin")), gymB);
    assertDenied(await admin.request("/gyms/not-a-uuid/admin"), gymA);
    auth.revoke("gym-admin");
    assertDenied(await admin.request(portal(gymA, "admin")), gymA);
  });

  await t.test("rejects a signed anonymous Auth identity before querying any membership", async () => {
    const visitor = await signInTenant("anonymous-auth");
    const before = auth.counts.membership;
    assertRedirect(await visitor.request("/account"), "/login?status=session-required");
    assertRedirect(await visitor.request(portal(gymA, "admin")), "/login?status=session-required");
    assert.equal(auth.counts.membership, before);
  });

  await t.test("prevents role switching regardless of user metadata and enables each assigned portal", async () => {
    const trainer = await signInTenant("trainer");
    assertPortal(await trainer.request(portal(gymA, "trainer")), gymA, "Trainer");
    assertDenied(await trainer.request(portal(gymA, "admin") + "?role=gym_admin"), gymA);

    const member = await signInTenant("member");
    assertPortal(await member.request(portal(gymA, "member")), gymA, "Member");
    assertDenied(await member.request(portal(gymA, "trainer")), gymA);
  });

  await t.test("requires an explicit gym choice and checks each gym's role", async () => {
    const multiple = await signInTenant("multiple");
    const chooser = await multiple.request("/account");
    assert.equal(chooser.headers.get("location"), null);
    assert.ok(chooser.body.includes("Choose a workspace"));
    assert.ok(chooser.body.includes('href="' + portal(gymA, "admin") + '"'));
    assert.ok(chooser.body.includes('href="' + portal(gymB, "trainer") + '"'));
    assertPortal(await multiple.request(portal(gymA, "admin")), gymA, "Gym Admin");
    assertPortal(await multiple.request(portal(gymB, "trainer")), gymB, "Trainer");
    assertDenied(await multiple.request(portal(gymB, "admin")), gymB);
  });

  await t.test("denies revoked, suspended, and unassigned users safely", async () => {
    for (const [name, gym, role] of [
      ["revoked-member", gymA, "member"],
      ["suspended-admin", suspendedGym, "admin"],
      ["unassigned", gymA, "admin"],
    ]) {
      const visitor = await signInTenant(name);
      const account = await visitor.request("/account");
      assert.ok(account.body.includes("No active workspaces"));
      assert.ok(!account.body.includes(gym.name));
      assertDenied(await visitor.request(portal(gym, role)), gym);
    }
  });

  await t.test("keeps the account usable and portals closed with missing permissions or tables", async () => {
    for (const name of ["permissions-missing", "tables-missing"]) {
      const visitor = await signInTenant(name);
      for (const path of ["/account", portal(gymA, "admin")]) {
        const response = await visitor.request(path);
        assert.ok(response.body.includes("Workspace access is temporarily unavailable"));
        assert.ok(response.body.includes(">Sign out</button>"));
        assert.ok(!response.body.includes("private fixture"));
        assert.ok(!response.body.includes(gymA.name));
        assert.ok(!response.body.includes('id="role-heading"'));
      }
    }
  });

  await t.test("loads the real directory route with accessible controls and bounded server pagination", async () => {
    const admin = await signInTenant("directory-admin");
    const portalPage = await admin.request(portal(gymA, "admin"));
    assertPortal(portalPage, gymA, "Gym Admin");
    assert.ok(portalPage.body.includes('href="' + directory(gymA) + '"'));
    const first = await admin.request(directory(gymA));
    assert.equal(first.status, 200);
    assert.ok(first.body.includes("Members directory"));
    assert.ok(first.body.includes('for="member-search"') && first.body.includes('for="member-status"'));
    assert.ok(first.body.includes('role="region"') && first.body.includes('aria-label="Members table"'));
    assert.ok(first.body.includes('href="' + directory(gymA) + '?add=1#add-member"'));
    assert.equal((first.body.match(/scope="row"/g) ?? []).length, 20);
    assert.ok(first.body.includes('href="' + directory(gymA) + '?page=2"'));
    assert.ok(!first.body.includes("Other gym fixture"));
    const second = await admin.request(directory(gymA) + "?page=2");
    assert.equal((second.body.match(/scope="row"/g) ?? []).length, 5);
    assert.ok(second.body.includes("Member 23") && second.body.includes("Taylor Archive"));
    assert.ok(!second.body.includes('aria-label="Next page"'));
    assert.ok((await admin.request(directory(gymA) + "?page=99")).body.includes("No members on this page"));
    assert.ok((await admin.request(directory(gymA) + "?page=0")).body.includes('href="' + directory(gymA) + '?page=2"'));
  });

  await t.test("searches two fields literally, filters statuses, and keeps filters across pages", async () => {
    const admin = await signInTenant("directory-admin");
    const path = directory(gymA);
    const byNumber = await admin.request(path + "?q=dir-23");
    assert.equal(auth.directoryRequests.at(-1)?.or, '(full_name.imatch."dir-23",member_number.imatch."dir-23")');
    assert.ok(byNumber.body.includes("Member 23") && !byNumber.body.includes("Member 22"),
      "Member-number search should show only its matching row. Empty: " + byNumber.body.includes("No matching members")
      + "; error: " + byNumber.body.includes("Members could not be loaded"));
    const punctuation = await admin.request(path + "?" + new URLSearchParams({ q: '"quoted, (qa)* \\' }));
    assert.ok(punctuation.body.includes("DIR-QUOTE") && !punctuation.body.includes("DIR-23"));
    const nonMatch = await admin.request(path + "?" + new URLSearchParams({ q: 'x"),status.eq.active,(' }));
    assert.ok(nonMatch.body.includes("No matching members"));
    const filtered = await admin.request(path + "?q=Member&status=active");
    assert.ok(decodeAttribute(filtered.body).includes('href="' + path + '?q=Member&status=active&page=2"'));
    const archived = await admin.request(path + "?status=archived");
    assert.ok(archived.body.includes("Taylor Archive") && !archived.body.includes("Member 23"));
    const empty = await signInTenant("directory-empty");
    assert.ok((await empty.request(directory(emptyGym))).body.includes("No members yet"));
  });

  await t.test("fails closed for missing grants, an upstream error, and unauthorized directory requests", async () => {
    const unavailable = await signInTenant("directory-grant-missing");
    const pending = await unavailable.request(directory(gymA));
    assert.ok(pending.body.includes("Directory data access is pending") && !pending.body.includes("private members grant detail"));
    const outage = await signInTenant("directory-error");
    const failed = await outage.request(directory(gymA));
    assert.ok(failed.body.includes("Members could not be loaded") && !failed.body.includes("private members provider detail"));

    const before = auth.counts.members;
    assertRedirect(await browser(origin).request(directory(gymA)), "/login?status=session-required");
    const anonymous = await signInTenant("anonymous-auth");
    assertRedirect(await anonymous.request(directory(gymA)), "/login?status=session-required");
    for (const [name, gym] of [
      ["trainer", gymA], ["member", gymA], ["directory-revoked", gymA], ["suspended-admin", suspendedGym], ["other-admin", gymA],
    ]) {
      const visitor = await signInTenant(name);
      const denied = await visitor.request(directory(gym) + "?role=gym_admin&page=2");
      assertDenied(denied, gym);
      assert.ok(!denied.body.includes("DIR-"));
    }
    assert.equal(auth.counts.members, before);
  });

  await t.test("validates required fields and length before sending a write", async () => {
    const admin = await signInTenant("directory-admin");
    const path = directory(gymA) + "?add=1";
    const page = await admin.request(path);
    assert.match(page.body, /<label[^>]+for="fullName">Full name<\/label>/);
    assert.match(page.body, /<label[^>]+for="memberNumber">Member number<\/label>/);
    const before = auth.counts.memberInserts;
    const required = await admin.request(path, formData(page, { fullName: "   ", memberNumber: "" }));
    assert.match(required.body, /Enter the full name\./);
    assert.match(required.body, /Enter the member number\./);
    assert.ok(/aria-describedby="fullName-error" aria-invalid="true"/.test(required.body), "The visible input must point to its error");
    const long = await admin.request(path, formData(page, { fullName: "A".repeat(201), memberNumber: "7".repeat(61) }));
    assert.match(long.body, /Use 200 characters or fewer\./);
    assert.match(long.body, /Use 60 characters or fewer\./);
    assert.equal(auth.counts.memberInserts, before);
  });

  await t.test("creates a normalized walk-in, refreshes the directory, and rejects duplicates without changing existing rows", async () => {
    const admin = await signInTenant("directory-admin");
    const path = directory(gymA);
    const filters = "?q=existing&status=archived&page=2";
    const filtered = await admin.request(path + filters);
    assert.ok(decodeAttribute(filtered.body).includes('href="' + path + filters + '&add=1#add-member"'));
    const addPath = path + filters + "&add=1";
    const page = await admin.request(addPath);
    assert.ok(decodeAttribute(page.body).includes('href="' + path + filters + '">Cancel'));
    const snapshot = structuredClone(auth.directoryRows);
    const before = auth.counts.memberInserts;
    const fields = { fullName: "  Dana Walk-in  ", memberNumber: "  WALK-001  " };
    const created = await admin.request(addPath, formData(page, fields));
    assert.match(created.body, /Member added/);
    assert.match(created.body, /Dana Walk-in/);
    assert.match(created.body, /WALK-001/);
    assert.ok(decodeAttribute(created.body).includes('href="' + path + filters + '">Done'));
    assert.equal(auth.counts.memberInserts, before + 1);
    assert.deepEqual(auth.memberPayloads.at(-1), { gym_id: gymA.id, full_name: "Dana Walk-in", member_number: "WALK-001" });
    const found = await admin.request(path + "?q=WALK-001&status=active");
    assert.match(found.body, /Dana Walk-in/);
    assert.equal((found.body.match(/scope="row"/g) ?? []).length, 1);

    const duplicate = await admin.request(addPath, formData(page, { ...fields, fullName: "Overwrite attempt" }));
    assert.match(duplicate.body, /This member number already exists in this gym\./);
    assert.ok(/aria-describedby="memberNumber-error" aria-invalid="true"/.test(duplicate.body), "The visible member number must point to its error");
    assert.doesNotMatch(duplicate.body, /private fixture constraint detail/);
    assert.deepEqual(auth.directoryRows.slice(0, snapshot.length), snapshot);
    assert.equal(auth.directoryRows.length, snapshot.length + 1);
    assert.equal(auth.directoryRows.at(-1).full_name, "Dana Walk-in");
  });

  await t.test("does not write on tampered, signed-out, wrong-role, cross-gym, revoked, or suspended submissions", async () => {
    const path = directory(gymA) + "?add=1";
    const admin = await signInTenant("directory-admin");
    const page = await admin.request(path);
    const fields = { fullName: "Unauthorized fixture", memberNumber: "DENIED-1" };
    const before = auth.counts.memberInserts;
    const injected = formData(page, fields);
    injected.append("gym_id", gymB.id);
    injected.append("user_id", userId);
    injected.append("status", "archived");
    const tampered = await admin.request(path, injected);
    assert.match(tampered.body, /This submission contains unsupported fields/);

    assertRedirect(await browser(origin).request(path, formData(page, fields)), "/login?status=session-required");
    for (const name of ["trainer", "member", "other-admin"]) {
      const visitor = await signInTenant(name);
      const directPage = await visitor.request(path);
      assert.doesNotMatch(directPage.body, /name="fullName"/);
      const denied = await visitor.request(path, formData(page, fields));
      assert.match(denied.body, /Workspace access denied|Gym Admin access is required/);
    }

    for (const [name, loseAccess] of [["directory-write-revocable", auth.revoke], ["directory-write-suspendable", auth.suspend]]) {
      const visitor = await signInTenant(name);
      const openForm = await visitor.request(path);
      loseAccess(name);
      const denied = await visitor.request(path, formData(openForm, fields));
      assert.match(denied.body, /Workspace access denied|Gym Admin access is required/);
    }
    assert.equal(auth.counts.memberInserts, before);
  });

  await t.test("reports pending write permissions without claiming that the member was added", async () => {
    const admin = await signInTenant("directory-write-pending");
    const path = directory(gymA) + "?add=1";
    const page = await admin.request(path);
    const before = auth.directoryRows.length;
    const blocked = await admin.request(path, formData(page, { fullName: "Pending fixture", memberNumber: "PENDING-1" }));
    assert.ok(/<p[^>]+data-form-error[^>]*>[^<]*Write permissions may still be pending/.test(blocked.body), "The pending message must be shown in the form");
    assert.doesNotMatch(blocked.body, /Member added|private fixture write-grant detail/);
    assert.equal(auth.directoryRows.length, before);
  });
});
