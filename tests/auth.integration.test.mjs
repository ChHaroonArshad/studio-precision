import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { calendarDateInZone, membershipEndDate } from "../src/lib/memberships/dates.ts";
import { integrationDiagnostics } from "./integration-diagnostics.mjs";

const require = createRequire(import.meta.url);
const userId = "e4063371-14ab-46b4-b44c-68ff75676a14";
const accountEmail = "studio-auth@example.test";
const fixturePassword = "Example-test-1234";
const expiredPath = "/login?mode=recovery&status=recovery-expired";
const project = fileURLToPath(new URL("../", import.meta.url));
const integrationTimeoutMs = 900_000;
const gymA = { id: "8ff94605-e24a-4331-aa01-028ec16f6650", name: "Aster Studio", status: "active" };
const gymB = { id: "c357451d-846d-455d-91f0-5bc312b86ef8", name: "Birch Studio", status: "active" };
const suspendedGym = { id: "0e6d819e-070f-4dc6-9f29-1a1350a9304d", name: "Closed Studio", status: "suspended" };
const emptyGym = { id: "6d313849-840f-4c57-b71d-74a1c3fe8550", name: "Empty Studio", status: "active" };
const kuwaitGym = { id: "e6500000-0000-4000-8000-000000000001", name: "Precision Kuwait", status: "active" };
const assignmentGym = { id: "e6800000-0000-4000-8000-000000000001", name: "Timeline Studio", status: "active" };
const fixtureCreatedAt = "2026-11-14T12:00:00.000Z";
const fixtureUpdatedAt = "2026-11-15T09:00:00.000Z";
const initialDirectoryRows = [
  ...Array.from({ length: 23 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, "0");
    return { gym_id: gymA.id, full_name: "Member " + suffix, member_number: "DIR-" + suffix, status: "active" };
  }),
  { gym_id: gymA.id, full_name: '"Quoted, (QA)* \\ Member', member_number: "DIR-QUOTE", status: "active" },
  { gym_id: gymA.id, full_name: "Taylor Archive", member_number: "DIR-ARCHIVE", status: "archived" },
  { gym_id: gymB.id, full_name: "Other gym fixture", member_number: "DIR-B", status: "active" },
  { gym_id: assignmentGym.id, full_name: "Timeline Member", member_number: "TERM-001", status: "active" },
  { gym_id: assignmentGym.id, full_name: "Archived Timeline Member", member_number: "TERM-002", status: "archived" },
].map((row, index) => ({ ...row, id: "e6300000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
  created_at: fixtureCreatedAt, updated_at: fixtureUpdatedAt }));
const activeMember = initialDirectoryRows[0];
const archivedMember = initialDirectoryRows.find((row) => row.status === "archived");
const attendanceOtherMember = initialDirectoryRows.find((row) => row.member_number === "DIR-03");
const foreignMember = initialDirectoryRows.find((row) => row.gym_id === gymB.id);
const assignmentMember = initialDirectoryRows.find((row) => row.member_number === "TERM-001");
const archivedAssignmentMember = initialDirectoryRows.find((row) => row.member_number === "TERM-002");
const filterPlan = "63a41000-0000-4000-8000-000000000001";
const filterTrainer = "63a41000-0000-4000-8000-000000000002";

function tenantEmail(name) {
  return name + "@example.test";
}

function portal(gym, role) {
  return "/gyms/" + gym.id + "/" + role;
}

function directory(gym) {
  return portal(gym, "admin") + "/members";
}

function profile(gym, member) {
  return directory(gym) + "/" + member.id;
}

function settings(gym) {
  return portal(gym, "admin") + "/settings";
}

function plans(gym) {
  return portal(gym, "admin") + "/membership-plans";
}

function trainers(gym) {
  return portal(gym, "admin") + "/trainers";
}

function assignedMember(gym, member) {
  return portal(gym, "trainer") + "/members/" + member.id;
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function fakeAuth({ paymentDatabase, nativeClasses = false } = {}) {
  const accessTokens = new Map();
  const refreshTokens = new Map();
  const challenges = new Map();
  const onboarding = { pending: new Map(), gyms: new Map(), invitations: new Map(), delivery: new Map(), signup: new Map() };
  const counts = { login: 0, refresh: 0, update: 0, logout: 0, membership: 0, members: 0,
    memberInserts: 0, memberProfiles: 0, memberUpdates: 0, authRequests: 0, dataRequests: 0, applicationGateReads: 0, brandingReads: 0,
    settingsReads: 0, settingsWrites: 0, settingsDirectWrites: 0, planReads: 0, planInserts: 0, planUpdates: 0 };
  const directoryRows = structuredClone(initialDirectoryRows);
  const settingsRows = new Map();
  const settingsActivity = new Map();
  const planRows = [];
  const assignmentRows = [];
  const assignmentState = { ready: false, calls: 0, lifecycleEvents: [] };
  const trainerAssignments = [];
  const trainerWorkloads = new Map();
  const trainerState = { ready: true, reads: 0, writes: 0, failure: false };
  const workouts = { exercises: [], workout_templates: [], workout_template_items: [], workout_assignments: [], workout_set_logs: [], calls: 0, pending: false };
  const classes = { types: [], sessions: [], bookings: [], calls: 0, requiresOccurrence: false, waitlist: null };
  let browserAvailability;
  const billing = { entries: [], calls: 0, recognized: false, term:{id:randomUUID(),plan_name:"QA Monthly Term",starts_on:"2026-11-01",
    ends_before:"2026-12-01",price_minor:"999",currency:"USD",currency_minor_digits:2,full_name:"QA Billing Member",member_number:"B-100"} };
  const reports = { state: "ready", calls: 0, useLedger: false };
  const notifications = new Map();
  const communicationInboxCalls = [];
  const announcementRows = new Map();
  const crm = { leads: [], writes: 0, failure: null };
  const retention = { mode: "pending", scopes: [] };
  const branding = { rows: new Map(), writes: 0 };
  const applicationHolds = new Set();
  const platform = {
    gyms: [], invites: new Map(), events: [], calls: 0, revoked: false, otpUsed: false,
    factorId: randomUUID(), challenge: randomUUID(),
  };
  const attendanceRows = [];
  const attendanceState = { ready: false, reads: 0, calls: 0, delayed: false, failure: false, visitsEnabled: false, checkouts: 0,
    review: null, correctionRows: [] };
  function hasActivePlanName(gymId, name) {
    return planRows.some((row) => row.gym_id === gymId && row.status === "active"
      && row.name.trim().toLowerCase() === name.trim().toLowerCase());
  }
  const gymNames = new Map();
  const tenantFixtures = new Map();
  function tenant(name, memberships, metadata = {}, isAnonymous = false) {
    const id = randomUUID();
    tenantFixtures.set(tenantEmail(name), { id, metadata, isAnonymous, rows: memberships.map(([gym, role, status = "active"]) =>
      ({ gym_id: gym.id, user_id: id, role, status, gyms: gym })) });
  }
  tenant("gym-admin", [[gymA, "gym_admin"]]);
  tenant("email-change", [[gymA, "gym_admin"]]);
  tenant("email-change-stale", [[gymA, "gym_admin"]]);
  tenant("attendance-admin", [[gymA, "gym_admin"]]);
  tenant("trainer", [[gymA, "trainer"]], { role: "gym_admin", full_name: "Jordan Ellis" });
  tenant("workout-admin", [[gymA, "gym_admin"]]);
  tenant("workout-trainer", [[gymA, "trainer"]], { full_name: "Finley Coach" });
  tenant("workout-member", [[gymA, "member"]]);
  tenant("workout-other", [[gymA, "member"]]);
  tenant("class-admin", [[gymA, "gym_admin"]]);
  tenant("class-trainer", [[gymA, "trainer"]], { full_name: "Avery Class Coach" });
  tenant("class-member", [[gymA, "member"]]);
  tenant("billing-admin", [[gymA, "gym_admin"]]);
  tenant("billing-member", [[gymA, "member"]]);
  tenant("platform-operator", []);
  tenant("platform-auditor", []);
  tenant("platform-directory", []);
  tenant("announcement-admin", [[gymA, "gym_admin"]]);
  tenant("announcement-reader", [[gymA, "member"]]);
  tenant("platform-hybrid", [[gymB, "member"]]);
  tenant("platform-invitee", []);
  tenant("platform-other", [], { platform_admin: true, aal: "aal2" });
  tenant("platform-tenant-admin", [[gymA, "gym_admin"]]);
  tenant("onboarding-invitee", []);
  tenant("trainer-assignment-a", [[gymA, "trainer"]], { full_name: "Avery Trainer" });
  tenant("trainer-assignment-b", [[gymA, "trainer"]], { full_name: "Casey Trainer" });
  tenant("trainer-assignment-revoked", [[gymA, "trainer", "revoked"]], { full_name: "Revoked Trainer" });
  tenant("trainer-assignment-foreign", [[gymB, "trainer"]], { full_name: "Foreign Trainer" });
  tenant("trainer-assignment-admin", [[gymA, "gym_admin"]]);
  tenant("trainer-assignment-revocable", [[gymA, "gym_admin"]]);
  tenant("trainer-assignment-suspended", [[suspendedGym, "trainer"]]);
  tenant("member", [[gymA, "member"]], { first_name: "Riley" });
  tenant("other-admin", [[gymB, "gym_admin"]]);
  tenant("branding-member-b", [[gymB, "member"]], { first_name: "Morgan" });
  tenant("revoked-member", [[gymA, "member", "revoked"]]);
  tenant("root-revocable", [[gymA, "gym_admin"]]);
  tenant("root-suspendable", [[gymA, "member"]]);
  tenant("suspended-admin", [[suspendedGym, "gym_admin"]]);
  tenant("multiple", [[gymA, "gym_admin"], [gymB, "trainer"]]);
  tenant("unassigned", [], { role: "super_admin" });
  tenant("anonymous-auth", [[gymA, "gym_admin"]], {}, true);
  tenant("permissions-missing", []);
  tenant("tables-missing", []);
  tenant("directory-admin", [[gymA, "gym_admin"]]);
  tenant("directory-advanced", [[gymA, "gym_admin"]]);
  tenant("directory-empty", [[emptyGym, "gym_admin"]]);
  tenant("directory-grant-missing", [[gymA, "gym_admin"]]);
  tenant("directory-error", [[gymA, "gym_admin"]]);
  tenant("directory-revoked", [[gymA, "gym_admin", "revoked"]]);
  tenant("directory-write-pending", [[gymA, "gym_admin"]]);
  tenant("directory-write-revocable", [[gymA, "gym_admin"]]);
  tenant("directory-write-suspendable", [[gymA, "gym_admin"]]);
  tenant("profile-read-pending", [[gymA, "gym_admin"]]);
  tenant("profile-write-pending", [[gymA, "gym_admin"]]);
  tenant("profile-edit-race", [[gymA, "gym_admin"]]);
  tenant("profile-revocable", [[gymA, "gym_admin"]]);
  tenant("profile-suspendable", [[gymA, "gym_admin"]]);
  tenant("settings-admin", [[gymA, "gym_admin"]]);
  tenant("settings-stale-membership-name", [[gymA, "gym_admin"]]);
  tenant("settings-read-pending", [[gymA, "gym_admin"]]);
  tenant("settings-rpc-denied", [[gymA, "gym_admin"]]);
  tenant("settings-revocable", [[gymA, "gym_admin"]]);
  tenant("settings-suspendable", [[gymA, "gym_admin"]]);
  tenant("plans-unconfigured", [[emptyGym, "gym_admin"]]);
  tenant("plans-kwd", [[kuwaitGym, "gym_admin"]]);
  tenant("plans-pending", [[gymA, "gym_admin"]]);
  tenant("plans-revocable", [[gymA, "gym_admin"]]);
  tenant("plans-suspendable", [[gymA, "gym_admin"]]);
  tenant("assignment-admin", [[assignmentGym, "gym_admin"]]);
  tenant("assignment-trainer", [[assignmentGym, "trainer"]]);
  tenant("assignment-customer", [[assignmentGym, "member"]]);
  tenant("assignment-revocable", [[assignmentGym, "gym_admin"]]);
  tenant("assignment-suspendable", [[assignmentGym, "gym_admin"]]);
  tenant("dashboard-member", [[gymA, "member"], [gymB, "member"]], { first_name: "Metadata name" });
  tenant("dashboard-unlinked", [[gymA, "member"]]);
  tenant("dashboard-empty", [[gymA, "member"]]);
  tenant("dashboard-expired", [[gymA, "member"]]);
  tenant("dashboard-no-timezone", [[gymA, "member"]]);
  tenant("dashboard-pending", [[gymA, "member"]]);
  tenant("dashboard-error", [[gymA, "member"]]);
  tenant("dashboard-revoked", [[gymA, "member", "revoked"]]);
  tenant("dashboard-suspended", [[suspendedGym, "member"]]);
  tenant("dashboard-anonymous", [[gymA, "member"]], {}, true);
  const assignmentFields = "id,previous_id,plan_name,starts_on,ends_before,duration_months,price_minor,currency,currency_minor_digits";
  const assignmentAccessFields = assignmentFields + ",access_state,access_revision,access_changed_at";
  const dashboardRequests = [];
  const dashboardSummaryReads = [];
  const trainerBriefReads = [];
  const dashboardContexts = new Map();
  const timezone = "America/New_York";
  const today = calendarDateInZone(timezone);
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - 1);
  const start = date.toISOString().slice(0, 10);
  const renewalStart = membershipEndDate(start, 1);
  function dashboard(name, gym, fullName, periods, zone = timezone) {
    const rows = [];
    for (const [plan, startsOn] of periods) {
      rows.push({ id: randomUUID(), previous_id: rows.at(-1)?.id ?? null, plan_name: plan,
        starts_on: startsOn, ends_before: membershipEndDate(startsOn, 1), duration_months: 1,
        price_minor: plan === "My next renewal" ? 250000 : 200000, currency: "PKR", currency_minor_digits: 2,
        purchased_benefits: plan === "My current snapshot" ? ["Previously purchased locker access"] :
          plan === "My next renewal" ? ["Two coaching orientations"] : null });
    }
    dashboardContexts.set(tenantEmail(name) + gym.id, {
      context: { full_name: fullName, member_id: name === "dashboard-unlinked" ? null : randomUUID(), timezone: zone }, rows,
    });
  }
  dashboard("member", gymA, "Riley Morgan", []);
  dashboard("workout-member", gymA, "Dara James", []);
  dashboardContexts.get(tenantEmail("workout-member") + gymA.id).context.member_id = activeMember.id;
  const past = Array.from({ length: 12 }, (_, index) => ["Past plan " + (index + 1), new Date(Date.UTC(2024, index, 1)).toISOString().slice(0, 10)]);
  dashboard("dashboard-member", gymA, "  Samira Patel  ", [...past, ["My current snapshot", start], ["My next renewal", renewalStart],
    ["Third booked term", membershipEndDate(renewalStart, 1)]]);
  dashboard("dashboard-member", gymB, "Samira Patel", [["Birch future snapshot", renewalStart]]);
  dashboard("branding-member-b", gymB, "Morgan Reed", [["Birch future snapshot", renewalStart]]);
  dashboard("dashboard-unlinked", gymA, "Casey Unlinked", []);
  dashboard("dashboard-empty", gymA, null, []);
  dashboard("dashboard-expired", gymA, "Expired Member", [["Previous snapshot", "2024-02-29"]]);
  dashboard("dashboard-no-timezone", gymA, "Missing Zone", [["Dated history", "2024-02-29"]], null);
  dashboard("dashboard-error", gymA, "Provider Error", [["Failed history", start]]);
  let password = fixturePassword;
  const directoryRequests = [];
  const memberPayloads = [];
  const memberUpdateRequests = [];
  let recoveryLink;
  let origin;

  function hasRole(auth, gymId, role) {
    return !auth?.user.is_anonymous && tenantFixtures.get(auth?.user.email)?.rows.some((row) => row.gym_id === gymId && row.role === role
      && row.status === "active" && row.gyms.status === "active");
  }
  function managesGym(auth, gymId) {
    return hasRole(auth, gymId, "gym_admin");
  }
  function coaches(auth, gymId, memberId) {
    return hasRole(auth, gymId, "trainer") && directoryRows.some(row => row.gym_id === gymId && row.id === memberId && row.status === "active")
      && trainerAssignments.some(row => row.gym_id === gymId && row.member_id === memberId && row.trainer_id === auth.user.id && !row.ended_at);
  }
  function ownWorkout(auth, gymId, memberId) {
    return hasRole(auth, gymId, "member") && dashboardFor(auth,gymId)?.context.member_id === memberId
      && directoryRows.some(row => row.gym_id === gymId && row.id === memberId && row.status === "active");
  }
  function canReadWorkout(auth, row) {
    return row && (managesGym(auth,row.gym_id) || coaches(auth,row.gym_id,row.member_id) || ownWorkout(auth,row.gym_id,row.member_id));
  }
  function trainerRoster(gymId) {
    return [...tenantFixtures.values()].flatMap(fixture => fixture.rows.filter(row => row.gym_id === gymId && row.role === "trainer")
      .map(row => ({ trainer_id: row.user_id, trainer_name: fixture.metadata.full_name ?? null, trainer_status: row.status })));
  }
  function dashboardFor(auth, gymId) {
    const fixture = tenantFixtures.get(auth?.user.email);
    if (!fixture || fixture.isAnonymous || !fixture.rows.some((row) => row.gym_id === gymId
      && row.role === "member" && row.status === "active" && row.gyms.status === "active")) return undefined;
    return dashboardContexts.get(auth.user.email + gymId);
  }

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const accountProfiles = new Map();
  const emailChanges = new Map();

  function session(identity, method, { expired = false, oldProof = false, aal = "aal1" } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const fixture = tenantFixtures.get(identity);
    const user = { id: fixture?.id ?? userId, email: identity, aud: "authenticated", role: "authenticated",
      is_anonymous: fixture?.isAnonymous ?? false, app_metadata: {}, user_metadata: fixture?.metadata ?? {},
      created_at: "2026-01-01T00:00:00Z", email_confirmed_at: "2026-01-01T00:00:00Z",
      factors: [tenantEmail("platform-operator"),tenantEmail("platform-auditor"),tenantEmail("platform-directory")].includes(identity)
        ? [{ id: platform.factorId, status: "verified", factor_type: "totp" }] : [] };
    const proof = { method, timestamp: now - (oldProof ? 1200 : 0) };
    const expiresAt = now + (expired ? -30 : 3600);
    const claims = { iss: origin + "/auth/v1", aud: "authenticated", role: "authenticated",
      exp: expiresAt, iat: now - (expired ? 3630 : 0), sub: user.id, session_id: randomUUID(),
      aal, is_anonymous: user.is_anonymous, amr: [proof], user_metadata: user.user_metadata };
    const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode(claims);
    const access = unsigned + "." + createHmac("sha256", "loopback-fixture").update(unsigned).digest("base64url");
    const refresh = randomUUID();
    const auth = { user, access, refresh, aal };
    accessTokens.set(access, auth);
    refreshTokens.set(refresh, auth);
    return { access_token: access, refresh_token: refresh, token_type: "bearer",
      expires_in: expiresAt - now, expires_at: expiresAt, user };
  }

  const server = createServer(async (request, response) => {
    const uri = new URL(request.url, origin);
    if (uri.pathname.startsWith("/auth/v1/")) counts.authRequests++;
    // Authorization preflight is tracked separately from operational reads asserted by the scenarios.
    const applicationGate = uri.pathname === "/rest/v1/rpc/application_account_available";
    if (applicationGate) counts.applicationGateReads++;
    else if (uri.pathname.startsWith("/rest/v1/")) counts.dataRequests++;
    const send = (status, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01", ...headers });
      response.end(JSON.stringify(body));
    };
    const fail = (status, code) => send(status, { code, message: code });
    const raw = await Array.fromAsync(request);
    const body = raw.length ? JSON.parse(Buffer.concat(raw).toString()) : {};
    const grant = uri.searchParams.get("grant_type");
    const auth = accessTokens.get(request.headers.authorization?.slice("Bearer ".length));

    if (applicationGate) return auth ? send(200, !auth.user.is_anonymous && !applicationHolds.has(auth.user.id)) : fail(403,"42501");
    if (uri.pathname === "/rest/v1/rpc/coaching_records") {
      const fixture = tenantFixtures.get(auth?.user.email);
      const authorized = fixture?.rows.some(row => row.gym_id === body.p_gym && row.role === body.p_role
        && row.status === "active" && row.gyms.status === "active" && ["trainer","member"].includes(row.role));
      return authorized ? send(200,{kind:"unavailable"}) : fail(403,"42501");
    }

    if (uri.pathname === "/studio-test/invitation" && request.method === "POST") {
      const row = onboarding.invitations.get(body.id);
      if (!row || row.email !== body.email || typeof body.path !== "string" || !/^\/signup\/join#[0-9a-f]{64}$/.test(body.path)
        || createHash("sha256").update(body.path.split("#")[1]).digest("hex") !== row.digest) return fail(400,"invalid_synthetic_delivery");
      onboarding.delivery.set(body.id, body.path);
      return send(200, {});
    }

    if (uri.pathname === "/rest/v1/rpc/provision_verified_owner" && request.method === "POST") {
      const tenant = tenantFixtures.get(auth?.user.email);
      if (!tenant || !auth.user.email_confirmed_at || auth.user.is_anonymous) return fail(403,"42501");
      const previous = onboarding.gyms.get(auth.user.id);
      if (previous) return send(200,{kind:"ready",gym:previous.id});
      if (tenant.rows.length || [...onboarding.gyms.values()].some(gym => gym.slug === body.p_slug)) return send(200,{kind:"conflict"});
      if (!body.p_confirm || Object.keys(body).sort().join(",") !== "p_confirm,p_currency,p_name,p_owner,p_slug,p_timezone")
        return send(200,{kind:"invalid"});
      const gym = { id: randomUUID(), name: body.p_name, status: "active", slug: body.p_slug };
      onboarding.gyms.set(auth.user.id,gym);
      tenant.rows.push({ gym_id:gym.id,user_id:auth.user.id,role:"gym_admin",status:"active",gyms:gym });
      return send(200,{kind:"ready",gym:gym.id});
    }
    if (uri.pathname === "/rest/v1/rpc/list_tenant_invitations" && request.method === "GET") {
      const gym = uri.searchParams.get("p_gym");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      return send(200,{kind:"ready",rows:[...onboarding.invitations.values()].filter(row=>row.gym===gym)
        .map(({ id,email,role,member_id,expires_at,accepted_at,revoked_at })=>({
          id,email,role,member_id,expires_at,disposition:accepted_at?"accepted":revoked_at?"revoked":Date.parse(expires_at)<=Date.now()?"expired":"pending",
        }))});
    }
    if (uri.pathname === "/rest/v1/rpc/manage_tenant_invitation" && request.method === "POST") {
      if (!managesGym(auth,body.p_gym)) return fail(403,"42501");
      if (body.p_action!=="issue") return send(200,"conflict");
      const linked = directoryRows.find(row=>row.id===body.p_member && row.gym_id===body.p_gym && row.status==="active" && !row.user_id);
      if (!["trainer","member"].includes(body.p_role) || (body.p_member && (body.p_role!=="member" || !linked))) return send(200,"conflict");
      if (onboarding.invitations.has(body.p_id)) return send(200,"unchanged");
      onboarding.invitations.set(body.p_id,{ id:body.p_id,gym:body.p_gym,email:body.p_email,role:body.p_role,member_id:body.p_member,
        digest:body.p_digest,expires_at:new Date(Date.now()+48*3600000).toISOString(),accepted_at:null,revoked_at:null });
      return send(200,"issued");
    }
    if (uri.pathname === "/rest/v1/rpc/prepare_tenant_invitation_signup" && request.method === "POST") {
      if (auth || Object.keys(body).sort().join(",") !== "p_challenge,p_email,p_name,p_token" || !/^[a-f0-9]{64}$/.test(body.p_challenge))
        return fail(403, "42501");
      const digest = createHash("sha256").update(body.p_token).digest("hex");
      const invite = [...onboarding.invitations.values()].find(row => row.email === body.p_email && row.digest === digest
        && !row.accepted_at && !row.revoked_at && Date.parse(row.expires_at) > Date.now());
      if (!invite) return send(200,false);
      onboarding.signup.set(invite.id, { digest: body.p_challenge, invite });
      return send(200,true);
    }

    if (["/rest/v1/rpc/accept_tenant_invitation", "/rest/v1/rpc/finish_tenant_invitation_signup"].includes(uri.pathname) && request.method === "POST") {
      const tenant=tenantFixtures.get(auth?.user.email);
      if (!tenant || auth.user.is_anonymous || !auth.user.email_confirmed_at) return fail(403,"42501");
      const completion = uri.pathname.endsWith("/finish_tenant_invitation_signup");
      const digest=createHash("sha256").update(completion ? body.p_challenge : body.p_token).digest("hex");
      const invite=completion ? [...onboarding.signup.values()].find(row=>row.digest===digest && row.invite.email===auth.user.email)?.invite
        : [...onboarding.invitations.values()].find(row=>row.email===auth.user.email && row.digest===digest);
      if (!invite || invite.revoked_at) return send(200,"unavailable");
      if (invite.accepted_at) return send(200,"already_accepted");
      if (Date.parse(invite.expires_at)<=Date.now()) return send(200,"expired");
      if (tenant.rows.some(row=>row.gym_id===invite.gym)) return send(200,"conflict");
      const gym=[gymA,gymB].find(gym=>gym.id===invite.gym);
      if (!gym) return send(200,"conflict");
      tenant.rows.push({gym_id:gym.id,user_id:auth.user.id,role:invite.role,status:"active",gyms:gym});
      const linked=directoryRows.find(row=>row.id===invite.member_id && row.gym_id===gym.id);
      if (linked) linked.user_id=auth.user.id;
      invite.accepted_at=new Date().toISOString();
      return send(200,"accepted");
    }

    if (uri.pathname === "/rest/v1/rpc/admin_member_directory") {
      const {p_gym:gym,p_filters:filters,p_page:page}=body;
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (auth.user.email!==tenantEmail("directory-advanced")
        && !(attendanceState.browserMember && auth.user.email===tenantEmail("attendance-admin"))) return fail(404,"PGRST202");
      if (!filters || typeof page!=="number") return fail(400,"unexpected_directory_filters");
      const options={ plans:[{id:filterPlan,name:"Fixture strength plan"}], trainers:[{id:filterTrainer,name:"Fixture Coach"}] };
      const needle = filters.search?.toLowerCase() ?? "";
      const phone = /^[+\d(). -]+$/.test(needle) ? needle.replace(/[^0-9]/g, "") : "";
      const invalid_selection=Boolean(filters.plan&&filters.plan!==filterPlan || filters.trainer&&filters.trainer!==filterTrainer);
      const rows=invalid_selection ? [] : directoryRows.filter(row=>row.gym_id===gym)
        .filter(row=>!filters.plan || row.member_number==="DIR-01")
        .filter(row=>!filters.trainer || row.member_number==="DIR-01")
        .filter(row=>!filters.membership || filters.membership==="current"&&row.member_number==="DIR-01")
        .filter(row=>!filters.joinedFrom || row.created_at.slice(0,10)>=filters.joinedFrom)
        .filter(row=>!filters.joinedTo || row.created_at.slice(0,10)<=filters.joinedTo)
        .filter(row=>!needle || row.full_name.toLowerCase().includes(needle) || row.member_number.toLowerCase().includes(needle)
          || row.contact_email?.includes(needle) || phone.length >= 3 && row.contact_phone?.includes(phone))
        .filter(row=>!filters.contact || Boolean(row.contact_email || row.contact_phone) === (filters.contact === "provided"))
        .filter(row=>filters.status==="all" || row.status===filters.status)
        .sort((x,y)=>filters.sort==="number" ? x.member_number.localeCompare(y.member_number) : x.full_name.localeCompare(y.full_name)*(filters.sort==="name-desc"?-1:1))
        .slice((page-1)*20,(page-1)*20+21);
      return send(200,{...options,rows,invalid_selection,needs_timezone:false,supports_contact:true});
    }
    if (uri.pathname === "/rest/v1/rpc/admin_member_overview") {
      const gym=uri.searchParams.get("p_gym");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (auth.user.email!==tenantEmail("directory-admin")||!settingsRows.get(gym)) return fail(404,"PGRST202");
      return send(200,{active_trainers:2,active_memberships:9,expiring_memberships:3,active_members:24,
        expired_memberships:4,registered_this_month:6,
        recent_registrations:[activeMember],popular_plans:[{plan_name:"Fixture strength plan",members:3}]});
    }
    if (uri.pathname === "/rest/v1/rpc/admin_member_finance") {
      const gym=uri.searchParams.get("p_gym");
      const member=uri.searchParams.get("p_member");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (!directoryRows.some(row=>row.gym_id===gym&&row.id===member)) return send(200,null);
      if (member!==activeMember.id || !billing.recognized) return send(200,{balances:[],entries:[]});
      const paid=billing.entries.reduce((sum,row)=>sum+BigInt(row.amount_minor)*(row.reversal_of?-1n:1n),0n);
      return send(200,{
        balances:[{currency:"USD",digits:2,billed:billing.term.price_minor,paid:String(paid),outstanding:String(BigInt(billing.term.price_minor)-paid)}],
        entries:billing.entries.map(row=>{
          const visible={...row,reversed_by:billing.entries.find(item=>item.reversal_of===row.id)?.id??null};
          delete visible.memo;
          return visible;
        }),
      });
    }
    if (uri.pathname === "/rest/v1/rpc/admin_member_operations") {
      const gym=uri.searchParams.get("p_gym");
      const member=uri.searchParams.get("p_member");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (!directoryRows.some(row=>row.gym_id===gym && row.id===member)) return send(200,null);
      const visible=workouts.workout_assignments.filter(row=>row.gym_id===gym && row.member_id===member);
      if(uri.searchParams.get("p_view")==="activity") return send(200,visible.flatMap(row=>[
        {kind:"workout_assigned",key:row.id,record_id:row.id,occurred_at:fixtureCreatedAt,label:row.title},
        ...(row.completed_at?[{kind:"workout_completed",key:row.id,record_id:row.id,occurred_at:row.completed_at,label:row.title}]:[]),
      ]));
      return send(200,visible.map(row=>({id:row.id,title:row.title,assigned_at:fixtureCreatedAt,scheduled_on:row.scheduled_on,
        timezone:row.timezone,ended_at:row.ended_at,completed_at:row.completed_at,exercises:row.prescription.length,template_trainer:"Fixture Coach"})));
    }
    if (uri.pathname === "/rest/v1/rpc/admin_membership_register") {
      const {p_gym:gym,p_filters:filters,p_page:page}=body;
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (!filters?.plan) return fail(404,"PGRST202");
      const today=calendarDateInZone(settingsRows.get(gym)?.timezone ?? "UTC");
      const options=planRows.filter(row=>row.gym_id===gym).map(row=>({id:row.id,name:row.name}));
      const invalid_selection=!options.some(row=>row.id===filters.plan);
      const rows=assignmentRows.filter(row=>row.gym_id===gym && row.plan_id===filters.plan)
        .filter(row=>!filters.from || row.ends_before>=filters.from)
        .filter(row=>!filters.to || row.ends_before<=filters.to)
        .filter(row=>!filters.status || filters.status==="all" || filters.status===(
          row.access_state==="cancelled" || row.access_state==="suspended" ? row.access_state :
            row.starts_on>today ? "upcoming" : row.ends_before<=today ? "expired" : "current"
        ))
        .slice((page-1)*20,(page-1)*20+21)
        .map(row=>({...row,member:directoryRows.find(member=>member.id===row.member_id),balance:null}));
      return send(200,{timezone:"UTC",today,plans:options,invalid_selection,rows});
    }

    if (uri.pathname === "/rest/v1/profiles") {
      if (!auth || auth.user.is_anonymous) return fail(403, "42501");
      const id = auth.user.id;
      const scope = uri.searchParams.get("id");
      const projection = uri.searchParams.get("select");
      if (!["id", "id,full_name,phone"].includes(projection)) return fail(400, "incorrect_profile_projection");
      if (request.method !== "POST" && scope !== "eq." + id) return fail(403, "42501");
      if (request.method === "GET") {
        const row = accountProfiles.get(id);
        return send(200, row ? [projection === "id" ? { id } : row] : []);
      }
      if (!["POST", "PATCH"].includes(request.method) || Object.keys(body).sort().join(",") !== "full_name,phone") {
        return fail(400, "incorrect_profile_write");
      }
      if (request.method === "POST" && accountProfiles.has(id)) return fail(409, "23505");
      if (request.method === "PATCH" && !accountProfiles.has(id)) return fail(406, "PGRST116");
      const row = { id, ...body };
      accountProfiles.set(id, row);
      return send(request.method === "POST" ? 201 : 200, row);
    }

    const platformOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/platform_(access|dashboard|workspace|provision|manage_invitation|accept|gym_status|gym_detail|user_directory|registered_count)$/)?.[1];
    if (platformOperation) {
      if (!auth || auth.user.is_anonymous) return fail(403,"42501");
      const isOperator = auth.user.email === tenantEmail("platform-operator") && !platform.revoked;
      const isAuditor = [tenantEmail("platform-auditor"), tenantEmail("platform-hybrid")].includes(auth.user.email);
      const canListUsers = auth.user.email === tenantEmail("platform-directory");
      const permissions = isOperator ? ["overview","provision","gym_status","audit"] : isAuditor ? ["overview","audit"]
        : canListUsers ? ["overview","identity_directory"] : [];
      if (platformOperation === "access") {
        return send(200, !permissions.length ? {kind:"denied"} : auth.aal !== "aal2"
          ? {kind:"step_up"} : {kind:"ready",permissions});
      }
      if (platformOperation === "accept") {
        platform.calls++;
        const invitation = platform.invites.get(body.p_invitation);
        if (!invitation || invitation.email !== auth.user.email || invitation.state === "cancelled") return send(200,"unavailable");
        if (invitation.state === "expired") return send(200,"expired");
        if (invitation.state === "accepted") return send(200,"already_accepted");
        invitation.state = "accepted";
        const gym = platform.gyms.find(row => row.id === invitation.gym_id);
        Object.assign(gym,{ status:gym.initialState,onboarding:"complete",memberships:1,invitation:null,updated_at:new Date().toISOString() });
        const fixture = tenantFixtures.get(auth.user.email);
        fixture.rows.push({ gym_id:gym.id,user_id:auth.user.id,role:"gym_admin",status:"active",gyms:gym });
        return send(200,"accepted");
      }
      if (!permissions.length || auth.aal !== "aal2") return fail(403,"42501");
      if (platformOperation === "registered_count") return send(200,tenantFixtures.size);
      if (platformOperation === "user_directory") {
        if (!canListUsers) return fail(403,"42501");
        if (body.p_search !== "Directory" || body.p_status !== "active" || body.p_role !== "member" || body.p_gym !== "fixture-gym" || body.p_page !== 1) {
          return send(200, []);
        }
        return send(200,[{ id: tenantFixtures.get(tenantEmail("announcement-reader")).id,
          full_name: "Directory Fixture", email: "directory-fixture@example.test", email_verified: true, status: "active",
          membership_count: 1, memberships: [{ gym_id: gymA.id, gym_name: gymA.name, role: "member", status: "active", gym_status: "active" }] }]);
      }
      if (platformOperation === "gym_detail") {
        const gym = platform.gyms.find(row => row.id === uri.searchParams.get("p_gym"));
        if (!gym) return send(200,null);
        const accepted = [...platform.invites.values()].find(invite => invite.gym_id === gym.id && invite.state === "accepted");
        return send(200, { ...gym, created_at: gym.updated_at, initial_admin_email: isOperator ? accepted?.email ?? null : null,
          activity: platform.events.filter(event => event.gym_id === gym.id) });
      }
      if (platformOperation === "dashboard"||platformOperation==="workspace") {
        const parameters=platformOperation==="workspace"?body:Object.fromEntries(uri.searchParams);
        const q=parameters.p_search?.toLowerCase()??"";
        const today=new Date().toISOString().slice(0,10);
        const from=parameters.p_from??today,to=parameters.p_to??today;
        const offset=(Number(parameters.p_page??1)-1)*12;
        const dashboard=platform.gyms.map(gym=>({...gym,created_at:gym.created_at??gym.updated_at}));
        const dateMatch=gym=>(!parameters.p_from||gym.created_at.slice(0,10)>=from)&&(!parameters.p_to||gym.created_at.slice(0,10)<=to);
        const statusMatch=gym=>!parameters.p_status||parameters.p_status==="all"||
          (parameters.p_status==="onboarding"?gym.onboarding==="awaiting_admin":gym.onboarding!=="awaiting_admin"&&gym.status===parameters.p_status);
        const gyms=dashboard.filter(gym=>dateMatch(gym)&&statusMatch(gym)&&(gym.name.toLowerCase().includes(q)||gym.slug.includes(q)))
          .sort((a,b)=>(parameters.p_sort==="oldest"?a.created_at.localeCompare(b.created_at):
            parameters.p_sort==="newest"?b.created_at.localeCompare(a.created_at):0)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
          .slice(offset,offset+13);
        const recent=dashboard.filter(dateMatch).slice(0,5).map(({id,name,created_at})=>({id,name,created_at}));
        const active=platform.gyms.filter(gym=>gym.status==="active").length;
        return send(200, { gyms:gyms.map(gym => ({...gym,invitation:isOperator ? gym.invitation : null})),
          activity:permissions.includes("audit")?platform.events:[],
          period:{from,to,today,registrations:recent.length,active_at_close:active,alerts:permissions.includes("audit")?platform.events.length:null,
            recent,trend:[{day:to,registrations:recent.length,active}]},
          stats:{total:platform.gyms.length,active:platform.gyms.filter(gym => gym.status === "active").length,
            suspended:platform.gyms.filter(gym => gym.status === "suspended" && gym.onboarding === "complete").length,
            onboarding:platform.gyms.filter(gym => gym.onboarding === "awaiting_admin").length,
            memberships:platform.gyms.reduce((sum,gym) => sum + gym.memberships,0),
            pending:platform.gyms.filter(gym => gym.invitation?.state === "pending").length } });
      }
      if (!isOperator) return fail(403,"42501");
      platform.calls++;
      function record(action,gymId,targetId = null,reason = null) {
        platform.events.unshift({id:randomUUID(),actor_id:auth.user.id,gym_id:gymId,target_id:targetId,action,reason_code:reason,
          occurred_at:new Date().toISOString()});
      }
      function prepare(gym,email,requestId) {
        const invitation = {id:randomUUID(), gym_id:gym.id, email, requestId,
          expires_at:new Date(Date.now()+172_800_000).toISOString(),state:"pending"};
        platform.invites.set(invitation.id,invitation);
        gym.invitation = invitation;
        record("invitation_issued",gym.id,invitation.id);
      }
      if (platformOperation === "provision") {
        if (platform.gyms.some(gym => gym.requestId === body.p_request)) return send(200,"unchanged");
        if (platform.gyms.some(gym => gym.slug === body.p_slug)) return send(200,"conflict");
        const gym = { id:randomUUID(),name:body.p_name,slug:body.p_slug,requestId:body.p_request,initialState:body.p_initial_state,
          status:"suspended",updated_at:new Date().toISOString(),onboarding:"awaiting_admin",memberships:0,invitation:null };
        platform.gyms.push(gym);
        record("gym_provisioned",gym.id);
        prepare(gym,body.p_email,body.p_request);
        return send(200,"created");
      }
      const gym = platform.gyms.find(row => row.id === body.p_gym);
      if (!gym) return send(200,"conflict");
      if (platformOperation === "gym_status") {
        if (gym.onboarding !== "complete" || gym.updated_at !== body.p_expected || gym.status === body.p_state) return send(200,"conflict");
        gym.status = body.p_state;
        gym.updated_at = new Date().toISOString();
        record(gym.status === "suspended" ? "gym_suspended" : "gym_restored",gym.id,null,body.p_reason);
        return send(200,"updated");
      }
      if ((gym.invitation?.id ?? null) !== body.p_expected) return send(200,"conflict");
      if (gym.invitation) {
        gym.invitation.state = "cancelled";
        record("invitation_cancelled",gym.id,gym.invitation.id);
        gym.invitation = null;
      }
      if (body.p_action === "cancel") return send(200,"cancelled");
      prepare(gym,body.p_email,body.p_request);
      return send(200,"issued");
    }

    if (uri.pathname === "/rest/v1/rpc/attendance_frequency") {
      const {p_gym:gym,p_from:from,p_to:to,p_plan:plan,p_page:page}=body;
      if (request.method !== "POST" || !managesGym(auth,gym)) return fail(403,"42501");
      if (!from || !to || from>to || !Number.isInteger(page)) return fail(400,"22023");
      const planId = "9219ec74-9470-416b-8c8f-e6eafdc41323";
      if (plan && plan!==planId) return send(200,{kind:"plan_unavailable"});
      const totals = attendanceState.review?.gym === gym ? {
        visits: 3, completed: 1, open: 1, known_durations: 1, unknown_durations: 2, known_minutes: 75, average_minutes: 75,
      } : undefined;
      return send(200,{kind:"ready",plans:[{id:planId,name:"Studio frequency plan"}],rows:page===1 ? [
        {id:activeMember.id,full_name:activeMember.full_name,member_number:activeMember.member_number,visits:plan?1:2},
      ]:[], ...(totals ? { totals } : {})});
    }
    if (["/rest/v1/rpc/gym_report","/rest/v1/rpc/gym_report_plan"].includes(uri.pathname)) {
      if (request.method !== "POST") return fail(405,"read_only_report");
      const gym = body.p_gym;
      if (!managesGym(auth, gym)) return fail(403, "42501");
      reports.calls++;
      if (reports.state === "pending") return fail(404, "PGRST202");
      if (reports.state === "unconfigured") return send(200, {kind: "unconfigured"});
      if (reports.state === "limited") return send(200, {kind: "limited"});
      const today = calendarDateInZone("Asia/Karachi");
      const to = body.p_to ?? today;
      const from = body.p_from ?? new Date(Date.parse(to) - 29 * 86_400_000).toISOString().slice(0, 10);
      if (to > today || from > to || Date.parse(to) - Date.parse(from) > 365 * 86_400_000) return fail(400, "22023");
      const selectedPlan=body.p_plan??null;
      const planId="9219ec74-9470-416b-8c8f-e6eafdc41323";
      if (selectedPlan&&selectedPlan!==planId) return send(200,{kind:"plan_unavailable"});
      const money = reports.useLedger ? (gym === gymA.id ? demoLedgerMoney(billing, from, to) : []) : [
        {currency: "USD", digits: 2, gross: "333", reversed: "83", net: "250", cash: "333", bank: "0",
          terms: 1, billed: "999", outstanding: "749", partial: 1, settled: 0, reversal_count: 1},
      ];
      return send(200, {
        kind: "ready", timezone: "Asia/Karachi", from, to, today, grain: 1,
        plan:selectedPlan,plan_options:[{id:planId,name:"Studio frequency plan"}],
        sold:1,registrations:selectedPlan?null:2,monthly:money.map(entry=>({month:from.slice(0,7)+"-01",
          currency:entry.currency,digits:entry.digits,net:entry.net})),
        membership: {active: 8, upcoming: 2, expired: 1, renewals: 3},
        plans: [{plan_name: reports.useLedger ? "Studio monthly" : '=HYPERLINK("https://example.test")', members: 8}],
        attendance: 12, workouts: {scheduled: 8, completed: 6},
        trainers: {active: 6, coaches: 2, started: 2, ended: 1},
        classes: {sessions: 5, class_cancelled: 1, completed: 3, capacity: 24, bookings: 19,
          member_cancelled: 2, class_cancelled_seats: 1, occupied: 15},
        money,
        trend: from === to ? [{day: to, through: to, attendance: 12, completions: 6}]
          : [{day: from, through: from, attendance: 5, completions: 2}, {day: to, through: to, attendance: 7, completions: 4}],
      });
    }

    if (uri.pathname === "/rest/v1/rpc/admin_payment_history") {
      const input=body;
      if (request.method!=="POST"||!managesGym(auth,input.p_gym)) return fail(403,"42501");
      if (paymentDatabase) return fail(404,"PGRST202");
      const needle=input.p_search?.toLowerCase()??"";
      const visible=input.p_gym===gymA.id&&(billing.term.full_name.toLowerCase().includes(needle)||billing.term.member_number.toLowerCase().includes(needle));
      const entries=visible?billing.entries
        .map(row=>({...row,status:row.reversal_of?"reversal":billing.entries.some(e=>e.reversal_of===row.id)?"reversed":"recorded"}))
        .filter(row=>(!input.p_from||row.recorded_on>=input.p_from)&&(!input.p_to||row.recorded_on<=input.p_to)
          && (input.p_method==="all"||row.method===input.p_method)&&(input.p_status==="all"||row.status===input.p_status))
        .sort((a,b)=>(a.recorded_at.localeCompare(b.recorded_at))*(input.p_sort==="oldest"?1:-1)||a.id.localeCompare(b.id))
        .slice(input.p_offset,input.p_offset+13):[];
      return send(200,{entries,obligations:[]});
    }

    const onlineOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(read_online_payments|start_checkout|request_online_refund|set_online_preference|simulator_payment_details)$/)?.[1];
    const billingOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(billing_workspace|payment_receipt|record_manual_payment|recognize_billing_obligation)$/)?.[1];
    const communicationOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(communication_inbox|communication_mark|communication_preference|communication_admin|communication_save_rules|communication_resend)$/)?.[1];
    const nutritionOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(nutrition_board|nutrition_write)$/)?.[1];
    const progressOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(member_progress_board|member_progress_write)$/)?.[1];
    const mediaOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(exercise_media_listing)$/)?.[1];
    const waitlistOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(class_waitlist_board|class_waitlist_action)$/)?.[1];
    const crmOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(crm_board|crm_write)$/)?.[1];
    const retentionOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(retention_board)$/)?.[1];
    const brandingOperation = uri.pathname === "/rest/v1/rpc/save_gym_branding" ? "save_gym_branding" : undefined;
    const classReadOrBooking = nativeClasses
      ? uri.pathname.match(/^\/rest\/v1\/rpc\/(class_board|class_roster|change_class_booking)$/)?.[1] : undefined;
    const localOperation = onlineOperation ?? billingOperation ?? communicationOperation ?? nutritionOperation
      ?? progressOperation ?? mediaOperation ?? waitlistOperation ?? classReadOrBooking ?? crmOperation ?? retentionOperation ?? brandingOperation;
    if (paymentDatabase && localOperation) {
      if (!auth) return fail(401, "42501");
      try {
        const input = request.method === "GET" ? Object.fromEntries(uri.searchParams) : body;
        return send(200, await paymentDatabase(auth.user, localOperation, input));
      } catch (error) {
        return fail(error?.code === "42501" ? 403 : 500, error?.code ?? "payment_fixture_error");
      }
    }
    if (uri.pathname === "/rest/v1/gym_branding") {
      counts.brandingReads++;
      const gym = uri.searchParams.get("gym_id")?.slice(3);
      if (!auth || request.method !== "GET") return fail(403, "42501");
      if (!["gym_admin", "trainer", "member"].some(role => hasRole(auth, gym, role))) return send(200, []);
      if (!paymentDatabase) return send(200, [branding.rows.get(gym)].filter(Boolean));
      try {
        return send(200, await paymentDatabase(auth.user, "gym_branding", { gym }));
      } catch (error) {
        return fail(500, error?.code ?? "branding_fixture_error");
      }
    }
    if (["/rest/v1/gym_receipt_profiles", "/rest/v1/trainer_operational_profiles"].includes(uri.pathname)) {
      const gym = uri.searchParams.get("gym_id")?.slice(3);
      if (request.method !== "GET" || !managesGym(auth, gym)) return fail(403, "42501");
      if (uri.pathname.endsWith("gym_receipt_profiles") && gym === gymA.id) {
        return send(200,[{issuer_name:"Fixture Gym Ltd",premises:"14 Synthetic Avenue",updated_at:fixtureUpdatedAt}]);
      }
      return send(200, []);
    }
    if (brandingOperation) {
      if (!managesGym(auth, body.p_gym)) return fail(403, "42501");
      if ((branding.rows.get(body.p_gym)?.revision ?? 0) !== body.p_revision) return send(200, null);
      const next = body.p_revision + 1;
      branding.writes++;
      branding.rows.set(body.p_gym, body.p_reset ? { revision: next, display_name: null, primary_color: null, accent_color: null,
        contact_email: null, contact_phone: null, logo: null, tagline: null } : { ...body.p_brand, revision: next });
      return send(200, next);
    }
    if (retentionOperation) {
      if (!managesGym(auth,body.p_gym)) return fail(403,"42501");
      retention.scopes.push(body.p_gym);
      if (retention.mode === "pending") return fail(404,"PGRST202");
      if (retention.mode !== "ready") return send(200,{kind:retention.mode});
      const name=body.p_gym===gymA.id?"Synthetic Local Retention Member":"Synthetic Foreign Retention Member";
      const today=calendarDateInZone("Asia/Karachi");
      const item={id:"d43200d9-8cb7-4475-acd8-c8c638e5104d",full_name:name,member_number:"R-120",recent_visits:1,
        previous_visits:4,scheduled_workouts:3,completed_workouts:1,unfinished_workouts:2,recent_bookings:0,previous_bookings:2,
        ends_before:today,has_renewal:false,signals:["attendance","workouts"]};
      return send(200,{kind:"ready",today,timezone:"Asia/Karachi",rows:body.p_view==="people" &&
        (!body.p_search || name.toLowerCase().includes(body.p_search.toLowerCase())) ? [item] : []});
    }
    if (crmOperation) {
      const params = request.method === "GET" ? Object.fromEntries(uri.searchParams) : body;
      const gym = params.p_gym;
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (crm.failure) return fail(404,crm.failure);
      if (crmOperation === "crm_write") {
        crm.writes++;
        if (params.p_kind!=="lead_create") return fail(403,"42501");
        const { name, source, email, phone, interests, staff, note } = params.p;
        const date = new Date().toISOString();
        const row = { id:randomUUID(),gym,name,source,email:email||null,phone:phone||null,interests,staff_id:staff||null,
          stage:"new",revision:1,converted_member:null,created_at:date,updated_at:date,note };
        crm.leads.push(row);
        return send(200,{status:"saved",id:row.id});
      }
      const today=calendarDateInZone("Asia/Karachi");
      const local=crm.leads.filter(row=>row.gym===gym);
      const envelope={today,timezone:"Asia/Karachi",staff:[]};
      if (params.p_view==="detail") {
        const row=local.find(item=>item.id===params.p_lead);
        if (!row) return send(200,null);
        return send(200,{...envelope,data:{lead:row,converted_number:null,similar_leads:[],similar_members:[],tasks:[],trials:[],referral:null,
          activity:[{id_str:"1",kind:"lead_create",note:row.note,actor:"Synthetic Admin",occurred_at:row.created_at}]}});
      }
      const filtered=local.filter(row=>(!params.p_stage||row.stage===params.p_stage) && row.name.toLowerCase().includes((params.p_search??"").toLowerCase()));
      const start=Number(params.p_offset)||0;
      const pageRows=filtered.slice(start,start+13).map(({id,name,stage,source,updated_at})=>({id,name,stage,source,updated_at,next_due:null}));
      return send(200,{...envelope,data:params.p_view==="pipeline"?pageRows:[],
        metrics:{leads:local.length,converted:0,trial_completed:0,trial_converted:0,due:0}});
    }
    if (waitlistOperation) {
      if (!classes.waitlist) return fail(404,"PGRST202");
      const gym = body.p_gym;
      if (!["gym_admin","trainer","member"].some(role=>hasRole(auth,gym,role))) return fail(403,"42501");
      const state = classes.waitlist;
      if (waitlistOperation === "class_waitlist_board") {
        return send(200,Object.fromEntries(body.p_sessions.map(id=>[id,id===state.session
          ? { mine: auth.user.id===state.user ? state.entry : null, waiting: state.entry?.state==="waiting"?1:0,
            held: 0, roster: [] } : null])));
      }
      if (!hasRole(auth,gym,"member") || auth.user.id!==state.user || body.p_session!==state.session) return fail(403,"42501");
      if (body.p_action==="join") {
        state.entry={id:randomUUID(),state:"waiting",deadline:null,position:1};
        return send(200,"waiting");
      }
      if (body.p_action==="leave" && body.p_entry===state.entry?.id) {
        state.entry={...state.entry,state:"left",position:null};
        return send(200,"left");
      }
      return send(200,"stale");
    }
    if (mediaOperation) {
      if (!["gym_admin", "trainer"].includes(body.p_role) || !hasRole(auth, body.p_gym, body.p_role)) return fail(403, "42501");
      return send(200, []);
    }
    if (progressOperation) {
      const sample = auth?.user?.id === tenantFixtures.get(tenantEmail("billing-member"))?.id;
      if (progressOperation === "member_progress_write") {
        return hasRole(auth, body.p_gym, "member") && sample && body.p_kind === "measurement" && body.p.weight === "70"
          ? send(200, true) : fail(403, "42501");
      }
      if (!["member","trainer"].includes(body.p_role) || !hasRole(auth, body.p_gym, body.p_role)) return fail(403, "42501");
      return send(200, { member: sample ? "55d7593a-a2a6-4bea-be6d-9c3374e93e4f" : null, roster: [],
        today: calendarDateInZone("Asia/Karachi"), records: [] });
    }
    if (nutritionOperation) {
      if (!hasRole(auth, body.p_gym, body.p_role)) return fail(403, "42501");
      const today = calendarDateInZone("Asia/Karachi");
      if (nutritionOperation === "nutrition_write") {
        return body.p_kind === "food" && body.p_role === "gym_admin" && body.p.source === "Synthetic source"
          ? send(200, true) : fail(403, "42501");
      }
      if (body.p_view === "diary") return send(200, { member: null, members: [], foods: [], day: body.p_day ?? today, today });
      if (body.p_view === "plans") return send(200, { foods: [], plans: [], plan: null, members: [], today });
      return send(200, { foods: [] });
    }
    if (uri.pathname === "/rest/v1/rpc/announcement_board" || uri.pathname === "/rest/v1/rpc/announcement_write") {
      const gym = body.p_gym;
      const admin = managesGym(auth,gym);
      const reader = hasRole(auth,gym,"member");
      const eligible = auth?.user.email === tenantEmail("announcement-reader");
      if (uri.pathname.endsWith("_board")) {
        if (!hasRole(auth,gym,body.p_role)) return fail(403,"42501");
        if (reader && body.p_status === "published" && body.p_page === 1 && body.p_search === "") {
          dashboardSummaryReads.push({ kind:"announcement_board",actorId:auth.user.id,gymId:gym });
        }
        const dashboardNotice = auth?.user.email === tenantEmail("dashboard-member") && gym === gymA.id ? [{
          id: "6da84d93-631a-45cf-b4aa-9cb588e7cd0f",gym_id:gym,title:"Coaching desk update",message:"Synthetic notice",
          status:"published",publish_on:today,expires_on:"2099-01-01",timezone,revision:null,audience:null,plan_id:null,
          member_numbers:null,recipient_count:null,published_at:null,archived_at:null,
        }] : [];
        return send(200,{ timezone: admin ? "Asia/Karachi" : null,
          items: [...dashboardNotice,...[...announcementRows.values()].filter(row => row.gym_id === gym &&
            (admin || (reader && eligible && row.status === "published")) &&
            (body.p_status === "all" || row.status === body.p_status) && row.title.toLowerCase().includes(body.p_search.toLowerCase()))
            .map(row => admin ? row : { ...row, revision:null, audience:null, plan_id:null, member_numbers:null,
              recipient_count:null, published_at:null, archived_at:null })] });
      }
      if (!admin) return fail(403,"42501");
      const row = announcementRows.get(body.p_id);
      const now = new Date().toISOString();
      if (body.p_action === "create") {
        if (row) return send(200,"stale");
        announcementRows.set(body.p_id,{ id:body.p_id,gym_id:gym,title:body.p_data.title,message:body.p_data.message,
          status:"draft", publish_on:body.p_data.starts, expires_on:body.p_data.expires, timezone:"Asia/Karachi",
          audience:body.p_data.audience,plan_id:null,member_numbers:body.p_data.numbers,
          revision:1,recipient_count:0,published_at:null,archived_at:null });
        return send(200,"saved");
      }
      if (!row || row.gym_id !== gym || row.revision !== body.p_revision) return send(200,"stale");
      if (body.p_action === "publish") {
        Object.assign(row,{ status:"published", published_at:now,recipient_count:1,revision:row.revision+1 });
        return send(200,"published");
      }
      if (body.p_action === "archive") {
        Object.assign(row,{ status:"archived", archived_at:now,revision:row.revision+1 });
        return send(200,"archived");
      }
      return send(200,"invalid");
    }
    if (communicationOperation) {
      const gym = body.p_gym;
      const authenticated = ["gym_admin", "trainer", "member"].some(role => hasRole(auth, gym, role));
      if (!authenticated || (body.p_role && !hasRole(auth, gym, body.p_role))) return fail(403, "42501");
      if (communicationOperation === "communication_inbox") {
        communicationInboxCalls.push({ actorId: auth.user.id, gymId: gym, role: body.p_role });
      }
      const key = gym + ":" + auth.user.id;
      if (!notifications.has(key)) {
        const created_at = new Date().toISOString();
        notifications.set(key, { items: body.p_role === "member" ? [{
          id: randomUUID(), kind: "payment_settled", category: "transactional", day: created_at.slice(0, 10), created_at, read: false,
        }] : [], preferences: [] });
      }
      const inbox = notifications.get(key);
      if (communicationOperation === "communication_inbox") {
        return send(200, { ...inbox, unread: inbox.items.filter(item => !item.read).length, timezone: "Asia/Karachi",
          verified: { email: true, sms: false, whatsapp: false }, items: inbox.items.slice(body.p_offset ?? 0) });
      }
      if (communicationOperation === "communication_mark") {
        const unread = inbox.items.filter(item => !item.read && (!body.p_event || item.id === body.p_event));
        for (const item of unread) item.read = true;
        return send(200, unread.length > 0);
      }
      if (communicationOperation === "communication_preference") {
        inbox.preferences = inbox.preferences.filter(item => item.channel !== body.p_channel || item.category !== body.p_category);
        inbox.preferences.push({ channel: body.p_channel, category: body.p_category, enabled: body.p_enabled, updated_at: new Date().toISOString() });
        return send(200, true);
      }
      if (!managesGym(auth, gym)) return fail(403, "42501");
      if (communicationOperation !== "communication_admin") return send(200, true);
      return send(200, { timezone: "Asia/Karachi", counts: { queued: 0, accepted: 0, failed: 0, delivered: 0 }, history: [],
        rules: { membership_days: [7, 3, 1], class_minutes: [1440, 60], billing_reminders: false, quiet_start: "21:00:00", quiet_end: "08:00:00" },
        usage: ["email", "sms", "whatsapp"].map(channel => ({ channel, enabled: false, used: 0 })) });
    }
    if (onlineOperation) {
      const gym = body.gym;
      if (!managesGym(auth, gym) && !hasRole(auth, gym, "member")) return fail(403, "42501");
      if (onlineOperation !== "read_online_payments") return fail(404, "PGRST202");
      return send(200, { connected: true, preference: null, attempts: [] });
    }
    if (billingOperation) {
      const input=request.method==="GET"?Object.fromEntries(uri.searchParams):body;
      const gym=input.p_gym;
      const admin=managesGym(auth,gym);
      const customer=hasRole(auth,gym,"member");
      const owner=customer&&auth.user.email===tenantEmail("billing-member");
      if(!admin&&!customer) return fail(403,"42501");
      const term=billing.term;
      const paid=billing.entries.reduce((total,e)=>total+BigInt(e.amount_minor)*(e.reversal_of?-1n:1n),0n);
      const owing=BigInt(term.price_minor)-paid;
      if(billingOperation==="billing_workspace"){
        const search=input.p_search?.toLowerCase()??"";
        const visible=gym===gymA.id&&(admin||owner)&&(!admin||!search||term.full_name.toLowerCase().includes(search)||term.member_number.toLowerCase().includes(search));
        const inRange=date=>(!input.p_from||date>=input.p_from)&&(!input.p_to||date<=input.p_to);
        const entries=visible&&input.p_view==="ledger"?billing.entries.filter(e=>inRange(e.recorded_on)).toReversed():[];
        if(input.p_view==="unbilled"&&!admin) return fail(403,"42501");
        const showTerm=input.p_view==="balances"?billing.recognized:input.p_view==="unbilled"&&!billing.recognized;
        const obligations=visible&&showTerm&&inRange(term.starts_on)?[{...term,paid_minor:paid.toString(),outstanding_minor:owing.toString()}]:[];
        return send(200,{ entries,obligations });
      }
      if(billingOperation==="payment_receipt"){
        const entry=gym===gymA.id&&(admin||owner)?billing.entries.find(row=>row.id===input.p_entry):null;
        if(!entry) return fail(403,"42501");
        const corrections=billing.entries.filter(row=>row.reversal_of===entry.id);
        const reversed=corrections.reduce((sum,row)=>sum+BigInt(row.amount_minor),0n);
        return send(200,{...entry,memo:admin?entry.memo:null,recorder_label:admin?"Fixture Recorder":"Gym staff",
          status:entry.reversal_of?"reversal":reversed===BigInt(entry.amount_minor)?"reversed":reversed>0n?"partially_reversed":"recorded",
          reversed_by:reversed===BigInt(entry.amount_minor)?corrections.at(-1)?.id??null:null,reversed_minor:reversed.toString(),
          corrections:corrections.map(({id,amount_minor,recorded_on,reference})=>({id,amount_minor,recorded_on,reference}))});
      }
      billing.calls++;
      if(!admin) return fail(403,"42501");
      if(gym!==gymA.id||input.p_term!==term.id) return send(200,"not_found");
      if(billingOperation==="recognize_billing_obligation"){
        if(billing.recognized) return send(200,"already_recognized");
        billing.recognized=true;
        return send(200,"recognized");
      }
      if(!billing.recognized) return send(200,"recognition_required");
      if(billing.entries.some(e=>e.request===input.p_request)) return send(200,"unchanged");
      const original=input.p_reversal?billing.entries.find(e=>e.id===input.p_reversal&&!e.reversal_of):null;
      if(input.p_reversal && !original) return send(200,"not_found");
      const remaining=original ? BigInt(original.amount_minor)-billing.entries.reduce((sum,row)=>sum+(row.reversal_of===original.id?BigInt(row.amount_minor):0n),0n) : null;
      const amount=input.p_amount??remaining?.toString();
      if(original && remaining===0n) return send(200,"already_reversed");
      if(remaining!==null && BigInt(amount)>remaining) return send(200,"excess_correction");
      if(!original&&BigInt(amount)>owing) return send(200,"overpayment");
      billing.entries.push({...term,id:randomUUID(),obligation_id:term.id,receipt_number:String(billing.entries.length+1),
        amount_minor:amount,method:original?.method??input.p_method,reference:input.p_reference||null,reversal_of:input.p_reversal,
        request:input.p_request,memo:input.p_memo,recorded_on:calendarDateInZone("Asia/Karachi"),recorded_at:new Date().toISOString(),timezone:"Asia/Karachi"});
      return send(200,original?"reversed":"recorded");
    }

    const classOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(class_board|class_roster|staff_class_calendar|save_class_type|save_class_session|reschedule_booked_class|cancel_class_session|change_class_booking)$/)?.[1];
    if (classOperation) {
      const input = request.method === "GET" ? Object.fromEntries(uri.searchParams) : body;
      const gym = input.p_gym;
      const admin = managesGym(auth,gym);
      const trainer = hasRole(auth,gym,"trainer");
      const customer = hasRole(auth,gym,"member");
      if (!admin && !trainer && !customer) return fail(403,"42501");
      if (classOperation === "staff_class_calendar") {
        if (!admin && (!trainer || input.p_trainer && input.p_trainer !== auth.user.id)) return fail(403,"42501");
        const dashboard = trainer && input.p_view === "day" && input.p_anchor === null;
        if (dashboard) trainerBriefReads.push({kind:"staff_class_calendar",gymId:gym,actorId:auth.user.id});
        const month = input.p_view === "month";
        const anchor=input.p_anchor??(dashboard||month?calendarDateInZone("Asia/Karachi"):"2026-12-01");
        const first = month ? anchor.slice(0, 7) + "-01" : anchor;
        const monthEnd = new Date(first + "T00:00:00Z");
        monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
        const until = month ? monthEnd.toISOString().slice(0, 10) : "2029-12-01";
        const instructor=tenantFixtures.get(tenantEmail("class-trainer")).id;
        const trainerId=trainer?auth.user.id:input.p_trainer;
        const knownTrainers = [instructor, ...["trainer-assignment-a","trainer-assignment-b","trainer-assignment-revoked"].map(name=>tenantFixtures.get(tenantEmail(name)).id)];
        const invalid_trainer=Boolean(admin&&trainerId&&!knownTrainers.includes(trainerId));
        const sessions=invalid_trainer?[]:classes.sessions
          .filter(row=>row.gym_id===gym&&(!trainerId||row.trainer===trainerId)
            && (!dashboard || calendarDateInZone("Asia/Karachi",new Date(row.starts_at)) === anchor))
          .map(row=>({...row,day:calendarDateInZone("Asia/Karachi",new Date(row.starts_at))}))
          .filter(row=>!month || row.day>=first && row.day<until);
        return send(200,{timezone:"Asia/Karachi",anchor,first,until,invalid_trainer,sessions,
          trainers:admin?[{id:instructor,name:"QA Class Trainer"}]:[]});
      }
      if (classOperation === "class_board") {
        if (trainer && input.p_view === "upcoming") trainerBriefReads.push({kind:"class_board",gymId:gym,actorId:auth.user.id});
        let sessions = classes.sessions.filter(row => row.gym_id === gym && (!trainer || row.trainer === auth.user.id));
        if (input.p_view === "mine" && customer) sessions = sessions.filter(row =>
          classes.bookings.some(b => b.session === row.id && b.actor === auth.user.id)
          || (classes.waitlist?.session === row.id && classes.waitlist.user === auth.user.id && classes.waitlist.entry));
        else sessions = sessions.filter(row => (input.p_view === "history") === (row.status === "Cancelled"));
        return send(200,{ timezone:"Asia/Karachi",linked:true,types:admin?classes.types.filter(row => row.gym_id === gym):[],
          sessions:sessions.map(row => {
            const own=customer?classes.bookings.findLast(b=>b.session===row.id&&b.actor===auth.user.id):null;
            return {...row,booked:classes.bookings.filter(b=>b.session===row.id&&!b.cancelled).length,
              own_booking:own?{id:own.id,cancelled:own.cancelled}:null};
          }) });
      }
      const current = classes.sessions.find(row => row.gym_id === gym && row.id === (input.p_session ?? input.p_id));
      if (classOperation === "class_roster") {
        if (!current || (!admin && !(trainer && current.trainer === auth.user.id))) return fail(403,"42501");
        return send(200,{title:current.title,instructor:current.instructor,starts_at:current.starts_at,timezone:current.timezone,
          cancelled:current.status==="Cancelled",bookings:classes.bookings.filter(b=>b.session===current.id).map(b=>({
            id:b.id,name:"QA Class Member",number:"C-100",booked_at:fixtureCreatedAt,
            status:b.cancelled?"Cancelled by member":current.cancelled_at?"Class cancelled":"Booked",
          }))});
      }
      classes.calls++;
      if (classOperation === "change_class_booking") {
        if (!customer) return fail(403,"42501");
        if (!current || current.cancelled_at) return send(200,"closed");
        if (input.p_cancel) {
          const booking=classes.bookings.find(b=>b.session===current.id&&b.actor===auth.user.id&&b.id===input.p_cancel);
          if (!booking || booking.cancelled) return send(200,"stale");
          booking.cancelled=true;
          return send(200,"booking_cancelled");
        }
        if (classes.bookings.some(b=>b.request===input.p_request&&b.actor===auth.user.id)) return send(200,"unchanged");
        classes.bookings.push({id:randomUUID(),session:current.id,actor:auth.user.id,request:input.p_request,cancelled:false});
        return send(200,"booked");
      }
      if (!admin) return fail(403,"42501");
      if (classOperation === "reschedule_booked_class") {
        if (!current || current.cancelled_at || current.revision !== input.p_revision) return send(200,"stale");
        if (classes.requiresOccurrence && !input.p_occurrence) return send(200,"ambiguous_time");
        if (input.p_local_start === current.local_start) return send(200,"schedule_unchanged");
        const duration = Date.parse(current.ends_at) - Date.parse(current.starts_at);
        const start = Date.parse(input.p_local_start + "+05:00");
        Object.assign(current,{ local_start: input.p_local_start, starts_at: new Date(start).toISOString(),
          ends_at: new Date(start + duration).toISOString(), revision: current.revision + 1 });
        return send(200,"rescheduled");
      }
      if (classOperation === "save_class_type") {
        if (!trainerRoster(gym).some(row=>row.trainer_id===input.p_trainer&&row.trainer_status==="active")) return send(200,"trainer_unavailable");
        classes.types.push({id:randomUUID(),gym_id:gym,title:input.p_title,description:input.p_description,duration_minutes:input.p_minutes,
          capacity:input.p_capacity,trainer_id:input.p_trainer,active:input.p_active,revision:1});
        return send(200,"saved");
      }
      if (classOperation === "save_class_session" && classes.requiresOccurrence && !input.p_occurrence)
        return fail(400,"P1301");
      if (classOperation === "cancel_class_session") {
        if (!current || current.cancelled_at) return send(200,"stale");
        current.cancelled_at=new Date().toISOString();
        current.status="Cancelled";
        current.revision++;
        return send(200,"class_cancelled");
      }
      const type=classes.types.find(row=>row.gym_id===gym&&row.id===input.p_type&&row.revision===input.p_type_revision);
      if (!type) return send(200,"stale_type");
      const starts=new Date(input.p_local_start+"+05:00");
      classes.sessions.push({id:randomUUID(),gym_id:gym,type_id:type.id,trainer:type.trainer_id,title:type.title,description:type.description,
        instructor:"Avery Class Coach",timezone:"Asia/Karachi",starts_at:starts.toISOString(),
        ends_at:new Date(starts.getTime()+type.duration_minutes*60000).toISOString(),capacity:type.capacity,revision:1,cancelled_at:null,
        status:"Scheduled",instructor_available:true,local_start:input.p_local_start,editable:true,eligible:true});
      return send(200,"saved");
    }

    const relation = uri.pathname.match(/^\/rest\/v1\/(exercises|workout_templates|workout_template_items|workout_assignments|workout_set_logs)$/)?.[1];
    if (relation) {
      if (!auth || request.method !== "GET") return fail(403,"42501");
      if (workouts.pending) return fail(404,"PGRST205");
      const params = uri.searchParams;
      const gym = params.get("gym_id")?.slice(3);
      const workload = relation === "workout_assignments" && params.get("select") === "id,title,assigned_at,ended_at,completed_at,workout_templates!inner()";
      const author = params.get("workout_templates.author_id");
      if (workload && (!managesGym(auth,gym) || !author || params.get("order") !== "assigned_at.desc,id.asc" || params.get("limit") !== "5")) {
        return fail(403,"42501");
      }
      const filters = ["gym_id","id","member_id","workout_id","template_id","author_id"].filter(key => params.has(key));
      const recentTemplates = relation === "workout_templates" && params.get("select") === "id,name,updated_at";
      if (recentTemplates) {
        if (!hasRole(auth,gym,"trainer") || params.get("author_id") !== "eq."+auth.user.id ||
          params.get("updated_at") !== "not.is.null" || params.get("limit") !== "3") return fail(403,"42501");
        trainerBriefReads.push({kind:"workout_templates",gymId:gym,actorId:auth.user.id});
      }
      const rows = workouts[relation].filter(row => filters.every(key => params.get(key) === `eq.${row[key]}`)
        && (!workload || workouts.workout_templates.some(template => template.gym_id === gym && template.id === row.template_id && author === `eq.${template.author_id}`))
        && (!recentTemplates || row.updated_at)
        && ["completed_at","ended_at"].every(key => params.get(key) !== "is.null" || row[key] === null)
        && (relation === "workout_assignments" ? canReadWorkout(auth,row) : relation === "workout_set_logs"
          ? canReadWorkout(auth,workouts.workout_assignments.find(assignment => assignment.gym_id === gym && assignment.id === row.workout_id))
          : managesGym(auth,gym) || hasRole(auth,gym,"trainer")));
      const order = params.get("order")?.split(",") ?? [];
      for (const part of order.toReversed()) {
        const [key,direction] = part.split(".");
        rows.sort((a,b) => String(a[key]).localeCompare(String(b[key]),"en",{numeric:true}) * (direction === "desc" ? -1 : 1));
      }
      const projection = params.get("select")?.split(",") ?? [];
      if (!gym || !projection.length || projection.includes("*")) return fail(400,"unexpected_workout_projection");
      const start = Number(params.get("offset") ?? 0);
      return send(200,rows.slice(start,start + Number(params.get("limit") ?? 1000))
        .map(row => Object.fromEntries(projection.map(key => [key,row[key]]))));
    }

    const workoutOperation = uri.pathname.match(/^\/rest\/v1\/rpc\/(save_exercise|save_workout_template|save_workout_template_metadata|schedule_workout|schedule_workout_batch|end_workout|log_workout)$/)?.[1];
    if (workoutOperation && request.method === "POST") {
      workouts.calls++;
      const gym = body.p_gym;
      const trainer = hasRole(auth,gym,"trainer");
      const admin = managesGym(auth,gym);
      if (workoutOperation === "save_exercise") {
        if (!trainer && !admin) return fail(403,"42501");
        workouts.exercises.push({ id:randomUUID(),gym_id:gym,name:body.p_name,instructions:body.p_instructions,muscle_group:body.p_muscle,
          equipment:body.p_equipment,kind:body.p_kind,image_ref:body.p_image,video_id:body.p_video });
        return send(200,"saved");
      }
      if (workoutOperation === "save_workout_template"||workoutOperation==="save_workout_template_metadata") {
        if (!trainer) return fail(403,"42501");
        const existing = workouts.workout_templates.find(row => row.gym_id === gym && row.id === body.p_template && row.author_id === auth.user.id);
        if (body.p_template && existing?.revision !== body.p_revision) return send(200,"conflict");
        if (!body.p_items.every(item => workouts.exercises.some(row => row.gym_id === gym && row.id === item.exercise_id))) return fail(400,"22023");
        const template = existing ?? { id:randomUUID(),gym_id:gym,author_id:auth.user.id,revision:0 };
        Object.assign(template,{ name:body.p_name,notes:body.p_notes,revision:template.revision + 1 });
        if(workoutOperation==="save_workout_template_metadata") Object.assign(template,{
          training_goal:body.p_goal||null,plan_weeks:body.p_weeks||null,schedule_notes:body.p_schedule||null,
        });
        if (!existing) workouts.workout_templates.push(template);
        workouts.workout_template_items = workouts.workout_template_items.filter(row => row.gym_id !== gym || row.template_id !== template.id);
        workouts.workout_template_items.push(...body.p_items.map((item,index) => ({ ...item,gym_id:gym,template_id:template.id,position:index + 1 })));
        return send(200,"saved");
      }
      if (workoutOperation === "schedule_workout"||workoutOperation==="schedule_workout_batch") {
        const members=workoutOperation==="schedule_workout"?[body.p_member]:[...body.p_members].sort();
        if (!members.length||new Set(members).size!==members.length) return fail(400,"22023");
        if (!members.every(member=>coaches(auth,gym,member))) return fail(403,"42501");
        if(body.p_through&&body.p_through<body.p_date) return send(200,"invalid_date");
        const prior=workouts.workout_assignments.filter(row=>row.gym_id===gym&&row.request_id===body.p_request);
        if(prior.length) return send(200,members.length===prior.length&&prior.every(row=>members.includes(row.member_id)
          && row.scheduled_on===body.p_date&&row.ends_on===(body.p_through??null)&&row.template_id===body.p_template
          && row.template_revision===body.p_revision)?"unchanged":"conflict");
        const template = workouts.workout_templates.find(row => row.gym_id === gym && row.id === body.p_template && row.revision === body.p_revision);
        if (!template) return send(200,"stale_template");
        const prescription = workouts.workout_template_items.filter(row => row.template_id === template.id).map(item => ({
          ...workouts.exercises.find(row => row.id === item.exercise_id), ...item,
        }));
        if(workouts.workout_assignments.some(row=>row.gym_id===gym&&members.includes(row.member_id)&&row.scheduled_on===body.p_date
          && !row.ended_at&&!row.completed_at)) return fail(409,"23505");
        workouts.workout_assignments.push(...members.map(member_id=>({ id:randomUUID(),gym_id:gym,member_id,request_id:body.p_request,
          template_id:template.id,template_revision:template.revision,training_goal:template.training_goal,plan_weeks:template.plan_weeks,
          schedule_notes:template.schedule_notes,ends_on:body.p_through??null,
          scheduled_on:body.p_date,timezone,title:template.name,notes:template.notes,prescription,ended_at:null,completed_at:null })));
        return send(200,"scheduled");
      }
      const workout = workouts.workout_assignments.find(row => row.gym_id === gym && row.id === body.p_workout);
      if (workoutOperation === "end_workout") {
        if (!workout || (!admin && !coaches(auth,gym,workout.member_id))) return fail(403,"42501");
        workout.ended_at = new Date().toISOString();
        return send(200,"ended");
      }
      if (!workout || !ownWorkout(auth,gym,workout.member_id)) return fail(403,"42501");
      const logs = workouts.workout_set_logs.filter(row => row.workout_id === workout.id);
      if (body.p_complete) {
        if (workout.completed_at) return send(200,"unchanged");
        if (logs.length !== workout.prescription.reduce((sum,item) => sum + item.sets,0)) return send(200,"sets_remaining");
        workout.completed_at = new Date().toISOString();
        return send(200,"completed");
      }
      if (logs.some(row => row.position === body.p_position && row.set_number === body.p_set)) return send(200,"unchanged");
      workouts.workout_set_logs.push({ gym_id:gym,workout_id:workout.id,position:body.p_position,set_number:body.p_set,performed:body.p_performed,weight_kg:body.p_weight });
      return send(200,"logged");
    }

    if (uri.pathname === "/auth/v1/signup" && request.method === "POST") {
      const redirect = new URL(uri.searchParams.get("redirect_to") ?? "http://invalid.example");
      if (redirect.hostname === "127.0.0.1" && redirect.pathname === "/auth/verify-tenant") {
        if (!body.code_challenge || body.email !== tenantEmail("new-invitee") || body.password !== fixturePassword
          || Object.keys(body.data ?? {}).length || tenantFixtures.has(body.email)) return fail(400,"invalid_invited_signup");
        onboarding.pending.set("invited-verify-fixture", { email:body.email, challenge:body.code_challenge, newInvitee:true });
        return send(200,{ id:randomUUID(),email:body.email,email_confirmed_at:null });
      }
      if (redirect.hostname !== "127.0.0.1" || redirect.pathname !== "/auth/verify-owner" || !body.code_challenge ||
        body.email !== tenantEmail("onboarding-owner") || Object.keys(body.data ?? {}).join(",") !== "owner_onboarding_draft")
        return fail(400,"invalid_synthetic_signup");
      if (!tenantFixtures.has(body.email)) tenant("onboarding-owner", [], body.data);
      onboarding.pending.set("owner-verify-fixture", { email:body.email, challenge:body.code_challenge });
      return send(200,{ id:tenantFixtures.get(body.email).id,email:body.email,email_confirmed_at:null });
    }

    if (uri.pathname === "/auth/v1/token" && grant === "password") {
      counts.login++;
      if (body.email === "offline@example.test") return fail(502, "unexpected_failure");
      if (body.email === "limited@example.test") return fail(429, "over_request_rate_limit");
      const passwordAccount = [accountEmail, "expired@example.test", "revoked@example.test"].includes(body.email);
      const tenantAccount = tenantFixtures.has(body.email);
      if ((!passwordAccount && !tenantAccount) || body.password !== (tenantAccount ? fixturePassword : password)) {
        return fail(400, "invalid_credentials");
      }
      const signedIn = session(body.email, "password", { expired: passwordAccount && body.email !== accountEmail,
        oldProof: body.email === tenantEmail("email-change-stale") });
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
      const pending=onboarding.pending.get(body.auth_code);
      if (pending) {
        if (pending.challenge!==challenge) return fail(400,"bad_code_verifier");
        onboarding.pending.delete(body.auth_code);
        if (pending.newInvitee) tenant("new-invitee", []);
        return send(200,session(pending.email,"email"));
      }
      if (challenges.get(body.auth_code) !== challenge) return fail(400, "bad_code_verifier");
      challenges.delete(body.auth_code);
      return send(200, session(accountEmail, body.auth_code === "ordinary-code" ? "password" : "recovery",
        { oldProof: body.auth_code === "old-proof" }));
    }

    if (uri.pathname === "/auth/v1/user" && request.method === "GET") {
      return auth ? send(200, auth.user) : fail(401, "bad_jwt");
    }

    if (uri.pathname === "/auth/v1/factors/" + platform.factorId + "/challenge" && request.method === "POST") {
      if (!auth?.user.factors.length) return fail(403,"insufficient_aal");
      return send(200,{ id:platform.challenge,type:"totp",expires_at:Math.floor(Date.now()/1000)+90 });
    }
    if (uri.pathname === "/auth/v1/factors/" + platform.factorId + "/verify" && request.method === "POST") {
      if (!auth?.user.factors.length || body.challenge_id !== platform.challenge || body.code !== "123456") return fail(400,"invalid_mfa_code");
      return send(200,session(auth.user.email,"totp",{aal:"aal2"}));
    }
    if (uri.pathname === "/auth/v1/verify" && request.method === "POST" && body.type === "invite") {
      if (platform.otpUsed || body.email !== tenantEmail("platform-invitee") || body.token !== "246810") return fail(400,"otp_expired");
      platform.otpUsed = true;
      return send(200,session(body.email,"invite"));
    }

    if (uri.pathname === "/auth/v1/user" && request.method === "PUT") {
      if (!auth) return fail(401, "bad_jwt");
      if (Object.hasOwn(body, "email")) {
        const email = typeof body.email === "string" && body.email.endsWith("@example.test") ? body.email : null;
        if (!email || auth.user.email !== tenantEmail("email-change")) return fail(400, "guarded_email_change_fixture");
        emailChanges.set(auth.user.id, { user: auth.user, email, old: false, new: false,
          redirect: uri.searchParams.get("redirect_to") });
        return send(200, { ...auth.user, new_email: email });
      }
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
      const returnStaleName = auth.user.email === tenantEmail("settings-stale-membership-name");
      return send(200, [...new Set([...rows, ...otherRows])].filter((row) =>
        filters.get("user_id") === "eq." + row.user_id && row.status === "active" && row.gyms.status === "active"
        && (!target || target === "eq." + row.gym_id))
        .map((row) => ({ ...row, gyms: { ...row.gyms, name: (returnStaleName ? undefined : gymNames.get(row.gym_id)) ?? row.gyms.name } })));
    }

    if (uri.pathname === "/rest/v1/rpc/trainer_workload_report" && request.method === "POST") {
      const { p_gym, p_from, p_to, p_trainer, p_offset } = body;
      if (!managesGym(auth, p_gym)) return fail(403, "42501");
      const timezone = "Asia/Karachi";
      const today = calendarDateInZone(timezone);
      const to = p_to ?? today;
      const from = p_from ?? today.slice(0, 7) + "-01";
      const rows = trainerRoster(p_gym).filter(row => !p_trainer || row.trainer_id === p_trainer)
        .slice(p_offset, p_offset + 21).map(row => {
          const recorded = trainerWorkloads.get(row.trainer_id);
          return { ...row, current_members: row.trainer_status === "active" ? trainerAssignments.filter(assignment =>
            assignment.gym_id === p_gym && assignment.trainer_id === row.trainer_id && !assignment.ended_at &&
            directoryRows.some(member => member.gym_id === p_gym && member.id === assignment.member_id && member.status === "active")).length : 0,
          scheduled: 0, completed: 0, cancelled: 0, scheduled_minutes: 0, completed_minutes: 0, capacity: 0, bookings: 0,
          held: 0, workouts_issued: 0, workouts_completed: 0, assignments_started: 0, assignments_ended: 0, assignments_at_close: 0,
          ...(recorded?.gym === p_gym && recorded.day >= from && recorded.day <= to ? recorded.metrics : {}) };
        });
      return send(200, p_trainer && !rows.length ? { kind: "trainer_unavailable" } : { kind: "ready", timezone, today, from, to, rows });
    }

    if (uri.pathname === "/rest/v1/rpc/trainer_membership_roster" && request.method === "POST") {
      const { p_gym:gym,p_search:search,p_plan:plan,p_expiry:expiry,p_page:page } = body;
      if (!hasRole(auth,gym,"trainer")) return fail(403,"42501");
      const zone=settingsRows.get(gym)?.timezone;
      const today=zone ? calendarDateInZone(zone) : null;
      const expiryCutoff = today && expiry ? new Date(Date.parse(today)+expiry*86_400_000).toISOString().slice(0,10) : null;
      const members=trainerAssignments.filter(row=>row.gym_id===gym && row.trainer_id===auth.user.id && !row.ended_at)
        .flatMap(assignment=>{
          const member=directoryRows.find(row=>row.gym_id===gym && row.id===assignment.member_id && row.status==="active");
          if (!member) return [];
          const term=today && assignmentRows.find(row=>row.gym_id===gym && row.member_id===member.id
            && row.access_state==="available" && row.starts_on<=today && row.ends_before>today);
          return [{id:member.id,full_name:member.full_name,member_number:member.member_number,assigned_at:assignment.assigned_at,
            plan:term?.plan_id??null,plan_name:term?.plan_name??null,ends_before:term?.ends_before??null}];
        });
      const normalized=search.toLowerCase();
      const plans=[...new Map(members.filter(row=>row.plan).map(row=>[row.plan,{id:row.plan,name:row.plan_name}])).values()];
      const rows=members.filter(row=>(!plan || row.plan===plan) && (!expiryCutoff || (row.ends_before && row.ends_before<=expiryCutoff))
        && [row.full_name,row.member_number].some(text=>text.toLowerCase().includes(normalized)))
        .sort((a,b)=>a.full_name.localeCompare(b.full_name)).slice((page-1)*20,(page-1)*20+21)
        .map(({id,full_name,member_number,assigned_at,plan_name,ends_before})=>
          ({id,full_name,member_number,assigned_at,plan_name,ends_before}));
      return send(200,{timezone_ready:Boolean(zone),plans,rows});
    }

    if (uri.pathname === "/rest/v1/trainer_availability" && request.method === "GET") {
      const gym=uri.searchParams.get("gym_id")?.slice(3);
      const trainer=uri.searchParams.get("trainer_id")?.slice(3);
      if (!browserAvailability || browserAvailability.gym!==gym || browserAvailability.trainer!==trainer
        || !(managesGym(auth,gym) || (hasRole(auth,gym,"trainer") && auth.user.id===trainer))) return fail(403,"42501");
      const row=browserAvailability.row;
      return send(200,row && (!uri.searchParams.has("cancelled_at") || !row.cancelled_at) ? [row] : []);
    }
    if (uri.pathname === "/rest/v1/rpc/save_trainer_availability" && request.method === "POST") {
      const { p_gym:gym,p_trainer:trainer,p_id:id,p_revision:revision,p_start:start,p_end:end,p_cancel:cancel }=body;
      const fixture=browserAvailability;
      if (!fixture || gym!==fixture.gym || trainer!==fixture.trainer
        || !(managesGym(auth,gym) || (hasRole(auth,gym,"trainer") && auth.user.id===trainer))) return fail(403,"42501");
      if (id && (fixture.row?.id!==id || fixture.row.revision!==revision || fixture.row.cancelled_at)) return send(200,"stale");
      if (start===fixture.conflictingStart) return send(200,"booked_conflict");
      if (cancel && fixture.row) {
        fixture.row.cancelled_at=new Date().toISOString();
        fixture.row.revision++;
        return send(200,"cancelled");
      }
      if (!start?.startsWith(fixture.day) || !end?.startsWith(fixture.day) || start>=end) return send(200,"invalid");
      fixture.row={id:id??randomUUID(),revision:(revision??0)+1,starts_at:start+":00Z",ends_at:end+":00Z",timezone:"UTC",cancelled_at:null};
      return send(200,"saved");
    }

    if (uri.pathname.startsWith("/rest/v1/rpc/trainer_") && request.method === "GET") {
      trainerState.reads++;
      if (!trainerState.ready) return fail(404, "PGRST202");
      if (trainerState.failure) return fail(500, "private_trainer_provider_error");
      const params = uri.searchParams;
      const gymId = params.get("p_gym_id");
      const offset = Number(params.get("p_offset"));
      const limit = Number(params.get("p_limit"));
      const trainerId = params.get("p_trainer_id");
      const roster = trainerRoster(gymId);
      if (uri.pathname.endsWith("trainer_roster")) {
        if (!managesGym(auth, gymId)) return send(200, []);
        return send(200, roster.filter(row => (!trainerId || row.trainer_id === trainerId)
          && (params.get("p_active_only") !== "true" || row.trainer_status === "active"))
          .sort((a, b) => (a.trainer_name ?? "").localeCompare(b.trainer_name ?? "")).slice(offset, offset + limit)
          .map(row => ({ ...row, member_count: row.trainer_status === "active" ? trainerAssignments.filter(assignment =>
            assignment.gym_id === gymId && assignment.trainer_id === row.trainer_id && !assignment.ended_at
            && directoryRows.some(member => member.id === assignment.member_id && member.status === "active")).length : 0 })));
      }
      if (uri.pathname.endsWith("trainer_assignment_members")) {
        const admin = managesGym(auth, gymId);
        const history = params.get("p_history") === "true";
        const memberId = params.get("p_member_id");
        const search = (params.get("p_query") ?? "").toLowerCase();
        if (!admin && (!hasRole(auth, gymId, "trainer") || history || trainerId)) return send(200, []);
        const rows = trainerAssignments.filter(row => row.gym_id === gymId && (!memberId || row.member_id === memberId)
          && Boolean(row.ended_at) === history && (admin ? !trainerId || trainerId === row.trainer_id : row.trainer_id === auth.user.id))
          .flatMap(row => {
            const member = directoryRows.find(member => member.gym_id === gymId && member.id === row.member_id);
            if (!member || (!admin && member.status !== "active") || (search && !member.full_name.toLowerCase().includes(search)
              && !member.member_number.toLowerCase().includes(search))) return [];
            const staff = admin ? roster.find(value => value.trainer_id === row.trainer_id) : undefined;
            return [{ assignment_id: row.id, trainer_id: admin ? row.trainer_id : null, trainer_name: staff?.trainer_name ?? null,
              trainer_status: staff?.trainer_status ?? null, member_id: row.member_id, full_name: member.full_name,
              member_number: member.member_number, member_status: member.status, assigned_at: row.assigned_at, ended_at: row.ended_at }];
          });
        return send(200, rows.slice(offset, offset + limit).map(row => ({ ...row, total_count: rows.length })));
      }
    }

    if (uri.pathname === "/rest/v1/rpc/change_trainer_assignment" && request.method === "POST") {
      trainerState.writes++;
      if (!trainerState.ready) return fail(404, "PGRST202");
      if (!managesGym(auth, body.p_gym_id)) return fail(403, "42501");
      if (Object.keys(body).sort().join(",") !== "p_expected_assignment_id,p_gym_id,p_member_id,p_trainer_id") return fail(400, "unexpected_trainer_assignment_payload");
      const current = trainerAssignments.find(row => row.gym_id === body.p_gym_id && row.member_id === body.p_member_id && !row.ended_at);
      if ((current?.id ?? null) !== body.p_expected_assignment_id) return send(200, "conflict");
      if (body.p_trainer_id && (!trainerRoster(body.p_gym_id).some(row => row.trainer_id === body.p_trainer_id && row.trainer_status === "active")
        || !directoryRows.some(row => row.gym_id === body.p_gym_id && row.id === body.p_member_id && row.status === "active"))) return send(200, "not_eligible");
      if ((current?.trainer_id ?? null) === body.p_trainer_id) return send(200, "unchanged");
      const time = new Date().toISOString();
      if (current) current.ended_at = time;
      if (!body.p_trainer_id) return send(200, "ended");
      trainerAssignments.push({ id: randomUUID(), gym_id: body.p_gym_id, member_id: body.p_member_id, trainer_id: body.p_trainer_id, assigned_at: time, ended_at: null });
      return send(200, "assigned");
    }

    if (uri.pathname === "/rest/v1/gym_settings" && request.method === "GET") {
      counts.settingsReads++;
      const gymId = uri.searchParams.get("gym_id")?.split("eq.")[1];
      if (!managesGym(auth, gymId)) return fail(403, "42501");
      const projection = uri.searchParams.get("select");
      if (projection === "currency" || projection === "timezone") {
        if ([...uri.searchParams.keys()].sort().join(",") !== "gym_id,select") return fail(400, "unexpected_plan_currency_projection");
        const current = settingsRows.get(gymId);
        return send(200, current ? [{ [projection]: current[projection] }] : []);
      }
      if (uri.searchParams.get("select") !== "timezone,currency,opening_hours,updated_at,gyms!inner(name)"
        || [...uri.searchParams.keys()].sort().join(",") !== "gym_id,select") {
        return fail(400, "unexpected_settings_projection");
      }
      if (auth.user.email === tenantEmail("settings-read-pending")) {
        return send(404, { code: "PGRST205", message: "private settings schema detail" });
      }
      const current = settingsRows.get(gymId);
      const gymName = gymNames.get(gymId) ?? tenantFixtures.get(auth.user.email)?.rows.find(row => row.gym_id === gymId)?.gyms.name;
      return send(200, current ? [{ ...current, gyms: { name: gymName } }] : []);
    }

    if (uri.pathname === "/rest/v1/rpc/read_gym_settings_activity" && request.method === "GET") {
      const gym = uri.searchParams.get("p_gym");
      if (!managesGym(auth, gym)) return fail(403, "42501");
      return send(200, (settingsActivity.get(gym) ?? []).slice(0, 8));
    }

    if (uri.pathname === "/rest/v1/rpc/read_attendance_settings" && request.method === "GET") {
      const config = attendanceState.review;
      const gym = uri.searchParams.get("p_gym");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (config?.gym !== gym) return fail(404,"PGRST202");
      return send(200,{ enabled: config.enabled, grace_days: config.grace, revision: config.revision });
    }

    if (uri.pathname === "/rest/v1/rpc/save_attendance_settings" && request.method === "POST") {
      const config = attendanceState.review;
      if (!managesGym(auth,body.p_gym) || config?.gym !== body.p_gym) return fail(403,"42501");
      if (Object.keys(body).sort().join(",") !== "p_enabled,p_expected,p_grace,p_gym"
        || typeof body.p_enabled !== "boolean" || !Number.isInteger(body.p_grace) || body.p_grace<0 || body.p_grace>7)
        return send(200,"invalid");
      if (body.p_expected !== config.revision) return send(200,"stale");
      Object.assign(config,{ enabled:body.p_enabled,grace:body.p_grace,revision:new Date().toISOString() });
      return send(200,"saved");
    }

    if (uri.pathname === "/rest/v1/rpc/read_attendance_corrections" && request.method === "GET") {
      const gym=uri.searchParams.get("p_gym");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      return send(200,attendanceState.correctionRows.filter(row => row.gym===gym && row.member===uri.searchParams.get("p_member")
        && row.day===uri.searchParams.get("p_day")).map(row=>row.evidence));
    }

    if (uri.pathname === "/rest/v1/rpc/save_gym_settings" && request.method === "POST") {
      counts.settingsWrites++;
      if (!managesGym(auth, body.p_gym_id)) return fail(403, "42501");
      if (Object.keys(body).sort().join(",") !== "p_currency,p_expected_updated_at,p_gym_id,p_name,p_opening_hours,p_timezone") {
        return fail(400, "unexpected_settings_update");
      }
      if (auth.user.email === tenantEmail("settings-rpc-denied")) {
        return send(403, { code: "42501", message: "private settings writer error" });
      }
      const current = settingsRows.get(body.p_gym_id);
      if (body.p_expected_updated_at !== (current?.updated_at ?? null)) return send(200, false);
      if (current && body.p_currency !== current.currency && planRows.some((row) => row.gym_id === body.p_gym_id)) {
        return send(409, { code: "23503", message: 'violates foreign key constraint "membership_plans_gym_currency_fkey"' });
      }
      const changed_fields = [
        gymNames.get(body.p_gym_id) !== body.p_name && "display_name",
        current?.timezone !== body.p_timezone && "timezone",
        current?.currency !== body.p_currency && "currency",
        JSON.stringify(current?.opening_hours) !== JSON.stringify(body.p_opening_hours) && "opening_hours",
      ].filter(Boolean);
      gymNames.set(body.p_gym_id, body.p_name);
      settingsRows.set(body.p_gym_id, {
        timezone: body.p_timezone, currency: body.p_currency, opening_hours: body.p_opening_hours,
        updated_at: new Date(Date.UTC(2026, 10, 29, 0, 0, counts.settingsWrites)).toISOString(),
      });
      if (changed_fields.length) settingsActivity.set(body.p_gym_id, [
        { saved_at: settingsRows.get(body.p_gym_id).updated_at, changed_fields }, ...(settingsActivity.get(body.p_gym_id) ?? []),
      ]);
      return send(200, true);
    }

    if (["/rest/v1/gyms", "/rest/v1/gym_settings"].includes(uri.pathname)
      && ["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
      counts.settingsDirectWrites++;
      return fail(403, "42501");
    }

    if (request.method === "HEAD" && ["/rest/v1/members", "/rest/v1/membership_plans"].includes(uri.pathname)) {
      const params = uri.searchParams;
      const gymId = params.get("gym_id")?.slice(3);
      if (!managesGym(auth, gymId)) return fail(403, "42501");
      const members = uri.pathname.endsWith("/members");
      const expectedFilters = "gym_id,select,status";
      if (params.get("select") !== "id" || !request.headers.prefer?.includes("count=exact")
        || [...params.keys()].sort().join(",") !== expectedFilters || params.get("status") !== (members?"neq.archived":"eq.active")) {
        return fail(400, "unexpected_workspace_count_projection");
      }
      if (members && auth.user.email === tenantEmail("directory-grant-missing")) return fail(403, "42501");
      const rows = members ? directoryRows.filter(row=>row.status!=="archived") : planRows.filter((row) => row.status === "active");
      return send(200, null, { "Content-Range": "*/" + rows.filter((row) => row.gym_id === gymId).length });
    }

    if (uri.pathname === "/rest/v1/membership_plans" && request.method === "GET") {
      counts.planReads++;
      const query = uri.searchParams;
      const gymId = query.get("gym_id")?.split("eq.")[1];
      if (!managesGym(auth, gymId)) return fail(403, "42501");
      if (["plans-pending","announcement-admin"].some(name => auth.user.email === tenantEmail(name))) return fail(404, "PGRST205");
      const offset = Number(query.get("offset"));
      if (query.get("select") === "id,name,duration_months,price_minor,currency,currency_minor_digits") {
        if (query.get("status") !== "eq.active" || query.get("order") !== "name.asc,id.asc"
          || query.get("limit") !== "100" || !Number.isSafeInteger(offset)) return fail(400, "unexpected_assignment_options");
        return send(200, planRows.filter((row) => row.gym_id === gymId && row.status === "active")
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(offset, offset + 100)
          .map(({ id, name, duration_months, price_minor, currency, currency_minor_digits }) =>
            ({ id, name, duration_months, price_minor, currency, currency_minor_digits })));
      }
      if (query.get("select") !== "id,name,description,duration_months,price_minor,currency,currency_minor_digits,status,updated_at"
        || query.get("order") !== "name.asc,id.asc" || query.get("limit") !== "13" || !query.has("offset")
        || !Number.isSafeInteger(offset) || offset < 0) return fail(400, "unexpected_plan_projection");
      return send(200, planRows.filter((row) => row.gym_id === gymId)
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
        .slice(offset, offset + 13)
        .map(({ id, name, description, duration_months, price_minor, currency, currency_minor_digits, status, updated_at }) =>
          ({ id, name, description, duration_months, price_minor, currency, currency_minor_digits, status, updated_at })));
    }

    if (uri.pathname === "/rest/v1/rpc/member_dashboard_context" && request.method === "GET") {
      const gymId = uri.searchParams.get("p_gym_id");
      dashboardRequests.push({ kind: "context", gymId });
      if ([...uri.searchParams.keys()].join(",") !== "p_gym_id") return fail(400, "unexpected_dashboard_context");
      if (auth?.user.email === tenantEmail("dashboard-pending")) return fail(404, "PGRST202");
      const fixture = dashboardFor(auth, gymId);
      return send(200, fixture ? [fixture.context] : []);
    }

    const memberSummary = uri.pathname.match(/^\/rest\/v1\/rpc\/(member_workspace_schedule|member_workspace_balance)$/)?.[1];
    if (memberSummary && request.method === "GET") {
      const gymId = uri.searchParams.get("p_gym");
      if ([...uri.searchParams.keys()].join(",") !== "p_gym") return fail(400,"unexpected_member_summary_scope");
      if (!hasRole(auth,gymId,"member")) return fail(403,"42501");
      dashboardSummaryReads.push({ kind:memberSummary,actorId:auth.user.id,gymId });
      const fixtures = auth.user.email === tenantEmail("dashboard-member") && gymId === gymA.id;
      const linked = Boolean(dashboardFor(auth,gymId)?.context.member_id);
      if (memberSummary === "member_workspace_balance") {
        return send(200,fixtures ? [{currency:"USD",digits:2,outstanding:"800"}] : []);
      }
      return send(200,{linked,trainer:fixtures ? {name:"Coach Avery"} : null,bookings:fixtures ? [{
        id:"c4153d73-4d53-4b47-a043-bc9f142dd184",title:"Mobility appointment",instructor:"Coach Avery",
        starts_at:new Date(Date.now()+86_400_000).toISOString(),timezone,
      }] : []});
    }

    if (uri.pathname === "/rest/v1/membership_assignments" && request.method === "GET") {
      const query = uri.searchParams;
      const gymId = query.get("gym_id")?.split("eq.")[1];
      const memberId = query.get("member_id")?.split("eq.")[1];
      if (query.get("select")==="id,purchased_benefits") {
        const ids=new Set(query.get("id")?.slice(4,-1).split(","));
        if (managesGym(auth,gymId)) {
          if (gymId===gymA.id && memberId===activeMember.id && ids.has(billing.term.id)) {
            return send(200,[{id:billing.term.id,purchased_benefits:["Stored orientation"]}]);
          }
          return send(200,assignmentRows.filter(row=>row.gym_id===gymId && row.member_id===memberId && ids.has(row.id))
            .map(row=>({id:row.id,purchased_benefits:row.purchased_benefits??null})));
        }
        const fixture=dashboardFor(auth,gymId);
        if (!fixture || fixture.context.member_id!==memberId) return fail(403,"42501");
        dashboardRequests.push({kind:"benefits",gymId,memberId});
        return send(200,fixture.rows.filter(row=>ids.has(row.id)).map(({id,purchased_benefits})=>({id,purchased_benefits})));
      }
      if (query.get("select")==="id" && query.get("previous_id")?.startsWith("eq.")) {
        if (!managesGym(auth,gymId)) return fail(403,"42501");
        return send(200,assignmentRows.filter(row=>row.gym_id===gymId && row.member_id===memberId &&
          row.previous_id===query.get("previous_id").slice(3)).map(row=>({id:row.id})));
      }
      const projection=query.get("select");
      const memberProjection=",member:members!membership_assignment_member_fk!inner(id,full_name,member_number)";
      const expectedTerms=projection===assignmentFields||projection===assignmentAccessFields;
      if ([assignmentFields+memberProjection,assignmentAccessFields+memberProjection].includes(projection)) {
        if (!managesGym(auth, gymId) || auth.user.is_anonymous) return fail(403,"42501");
        if (!assignmentState.ready) return fail(404,"PGRST205");
        if (query.get("id")?.startsWith("eq.")) {
          const syntheticBillingTerm={...billing.term,gym_id:gymA.id,member_id:activeMember.id,purchased_benefits:["Stored orientation"],
            duration_months:1,previous_id:null};
          const term = [...assignmentRows,syntheticBillingTerm].find(row => row.id===query.get("id").slice(3) && row.gym_id===gymId);
          const member = term && directoryRows.find(row => row.id===term.member_id && row.gym_id===gymId);
          return send(200, member ? [{ ...term, member: { id:member.id,full_name:member.full_name,member_number:member.member_number } }] : []);
        }
        if (query.get("order") !== "starts_on.desc,id.asc" || query.get("limit") !== "21") return fail(400,"incorrect_register_range");
        const from = query.get("starts_on");
        const until = query.get("ends_before");
        const rawSearch = query.get("member.or");
        const pattern = rawSearch && /^\(full_name\.imatch\."((?:[^"\\]|\\.)*)",member_number\.imatch\."\1"\)$/.exec(rawSearch);
        if (rawSearch && !pattern) return fail(400,"incorrect_register_search");
        const search = pattern && new RegExp(pattern[1].replace(/\\(.)/g, "$1"),"iu");
        const offset = Number(query.get("offset"));
        return send(200, assignmentRows.filter(row => row.gym_id === gymId
          && (!from || (from.startsWith("lte.") ? row.starts_on <= from.slice(4) : row.starts_on > from.slice(3)))
          && (!until || (until.startsWith("lte.") ? row.ends_before <= until.slice(4) : row.ends_before > until.slice(3))))
          .flatMap(row => {
            const member = directoryRows.find(member => member.id === row.member_id && member.gym_id === gymId);
            return member && (!search || search.test(member.full_name) || search.test(member.member_number))
              ? [{ ...row, member: { id: member.id, full_name: member.full_name, member_number: member.member_number } }] : [];
          }).sort((a,b) => b.starts_on.localeCompare(a.starts_on) || a.id.localeCompare(b.id)).slice(offset, offset + 21));
      }
      if (expectedTerms && !managesGym(auth, gymId)) {
        const fixture = dashboardFor(auth, gymId);
        if (!fixture || memberId !== fixture.context.member_id) return fail(403, "42501");
        dashboardRequests.push({ kind: "history", gymId, memberId, ...Object.fromEntries(query) });
        if (auth.user.email === tenantEmail("dashboard-error")) {
          return send(500, { code: "fixture_outage", message: "private history provider detail" });
        }
        const from = query.get("starts_on");
        const until = query.get("ends_before");
        const offset = Number(query.get("offset"));
        const limit = Number(query.get("limit"));
        if (from?.startsWith("lte.") && until === "gt." + from.slice(4)) {
          return send(200, fixture.rows.filter((row) => row.starts_on <= from.slice(4) && row.ends_before > until.slice(3)));
        }
        if (from?.startsWith("gt.") && query.get("order") === "starts_on.asc" && limit === 1) {
          return send(200, fixture.rows.filter((row) => row.starts_on > from.slice(3) &&
            (!query.has("access_state") || !row.access_state || row.access_state==="available")).slice(0, 1));
        }
        if (query.get("order") === "starts_on.desc" && [1, 13].includes(limit) && !from && !until) {
          return send(200, fixture.rows.toReversed().slice(offset, offset + limit));
        }
        return fail(400, "unexpected_dashboard_history_filters");
      }
      if (!assignmentState.ready) return fail(404, "PGRST205");
      if (!managesGym(auth, gymId) || !memberId) return fail(403, "42501");
      if (!expectedTerms) {
        return fail(400, "unexpected_assignment_projection");
      }
      const rows = assignmentRows.filter((row) => row.gym_id === gymId && row.member_id === memberId)
        .sort((a, b) => b.starts_on.localeCompare(a.starts_on));
      const start = query.get("starts_on")?.slice(4);
      const end = query.get("ends_before")?.slice(3);
      if (start && start === end) return send(200, rows.filter((row) => row.starts_on <= start && row.ends_before > end));
      const offset = Number(query.get("offset"));
      const limit = Number(query.get("limit"));
      if (query.get("order") !== "starts_on.desc" || ![1, 13].includes(limit)) return fail(400, "unexpected_assignment_range");
      return send(200, rows.slice(offset, offset + limit));
    }

    if (uri.pathname === "/rest/v1/rpc/transition_membership" && request.method === "POST") {
      if (!managesGym(auth,body.p_gym)) return fail(403,"42501");
      if (Object.keys(body).sort().join(",") !== "p_action,p_confirm,p_gym,p_reason,p_revision,p_term"
        || body.p_confirm!==true || typeof body.p_reason!=="string" || !body.p_reason.trim()) return send(200,"invalid");
      const row=assignmentRows.find(term=>term.gym_id===body.p_gym&&term.id===body.p_term);
      if (!row) return send(200,"missing");
      if (body.p_revision!==row.access_revision) return send(200,"stale");
      const transition={suspend:["available","suspended"],resume:["suspended","available"],cancel:[row.access_state,"cancelled"]}[body.p_action];
      if (!transition || row.access_state==="cancelled" || transition[0]!==row.access_state) return send(200,"invalid_transition");
      const previous=row.access_state==="suspended"?"suspended":"current";
      Object.assign(row,{access_state:transition[1],access_revision:row.access_revision+1,access_changed_at:new Date().toISOString()});
      assignmentState.lifecycleEvents.push({term:row.id,gym:row.gym_id,revision:row.access_revision,action:body.p_action,
        previous_state:previous,resulting_state:row.access_state,reason:body.p_reason,effective_at:row.access_changed_at,changed_by_you:true});
      return send(200,"saved");
    }

    if (uri.pathname === "/rest/v1/rpc/read_membership_access_events" && request.method === "GET") {
      const gym=uri.searchParams.get("p_gym");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      return send(200,assignmentState.lifecycleEvents.filter(row=>row.gym===gym&&row.term===uri.searchParams.get("p_term")).toReversed());
    }

    if (uri.pathname === "/rest/v1/rpc/append_membership_assignment" && request.method === "POST") {
      assignmentState.calls++;
      if (!managesGym(auth, body.p_gym_id)) return fail(403, "42501");
      if (Object.keys(body).sort().join(",") !== "p_expected_latest_id,p_gym_id,p_member_id,p_plan_id,p_starts_on") {
        return fail(400, "unexpected_assignment_write");
      }
      const member = directoryRows.find((row) => row.id === body.p_member_id && row.gym_id === body.p_gym_id && row.status === "active");
      const plan = planRows.find((row) => row.id === body.p_plan_id && row.gym_id === body.p_gym_id && row.status === "active");
      if (!member || !plan || !settingsRows.get(body.p_gym_id)?.timezone) return fail(422, "PT422");
      const latest = assignmentRows.filter((row) => row.gym_id === member.gym_id && row.member_id === member.id).at(-1);
      if (body.p_expected_latest_id !== (latest?.id ?? null)) return fail(409, "PT409");
      if (latest && body.p_starts_on < latest.ends_before) return fail(409, "23P01");
      const end = membershipEndDate(body.p_starts_on, plan.duration_months);
      if (!end) return fail(400, "22023");
      const row = { id: randomUUID(), gym_id: member.gym_id, member_id: member.id, previous_id: latest?.id ?? null, plan_id: plan.id,
        plan_name: plan.name, starts_on: body.p_starts_on, ends_before: end, duration_months: plan.duration_months,
        price_minor: plan.price_minor, currency: plan.currency, currency_minor_digits: plan.currency_minor_digits };
      assignmentRows.push(row);
      return send(200, row.id);
    }

    if (uri.pathname === "/rest/v1/membership_plans" && request.method === "POST") {
      counts.planInserts++;
      if (!managesGym(auth, body.gym_id) || settingsRows.get(body.gym_id)?.currency !== body.currency) return fail(403, "42501");
      const expectedFields = (body.benefits ? "benefits," : "") + "currency,currency_minor_digits,description,duration_months,gym_id,name,price_minor,status";
      if (Object.keys(body).sort().join(",") !== expectedFields
        || typeof body.price_minor !== "string" || !/^\d{1,12}$/.test(body.price_minor)
        || request.headers.prefer?.includes("return=representation") || !request.headers.prefer?.includes("missing=default")) {
        return fail(400, "unexpected_plan_write");
      }
      if (body.status === "active" && hasActivePlanName(body.gym_id, body.name)) return fail(409, "23505");
      planRows.push({ ...body, price_minor: Number(body.price_minor), id: randomUUID(), updated_at: fixtureUpdatedAt });
      response.writeHead(201);
      return response.end();
    }

    if (uri.pathname === "/rest/v1/membership_plans" && request.method === "PATCH") {
      counts.planUpdates++;
      const query = uri.searchParams;
      const gymId = query.get("gym_id")?.split("eq.")[1];
      if (!managesGym(auth, gymId)) return fail(403, "42501");
      if (Object.keys(body).join() !== "status" || !["active", "inactive"].includes(body.status)
        || [...query.keys()].sort().join(",") !== "gym_id,id,status,updated_at"
        || !request.headers.prefer?.includes("count=exact") || request.headers.prefer?.includes("return=representation")) {
        return fail(400, "unexpected_plan_update");
      }
      const current = planRows.find((row) => row.gym_id === gymId && query.get("id") === "eq." + row.id
        && query.get("status") === "eq." + row.status && query.get("updated_at") === "eq." + row.updated_at);
      if (current) {
        if (body.status === "active" && hasActivePlanName(gymId, current.name)) return fail(409, "23505");
        current.status = body.status;
        current.updated_at = new Date(Date.UTC(2026, 10, 29, 0, 0, counts.planUpdates)).toISOString();
      }
      response.writeHead(204, { "Content-Range": current ? "0-0/1" : "*/0" });
      return response.end();
    }

    if (uri.pathname === "/rest/v1/members" && request.method === "POST") {
      counts.memberInserts++;
      memberPayloads.push(body);
      if (!managesGym(auth, body.gym_id)) return fail(403, "42501");
      if (uri.searchParams.has("select") || request.headers.prefer?.includes("return=representation")) {
        return send(403, { code: "42501", message: "PostgREST's write representation requires the primary key" });
      }
      const { full_name, member_number, gym_id, contact_email, contact_phone, ...extra } = body;
      if (!request.headers.prefer?.includes("missing=default") || Object.keys(extra).length ||
        [full_name, member_number, gym_id].some(value => typeof value !== "string") ||
        (contact_email !== undefined && !/^[^\s@]+@[a-z0-9.-]+\.[a-z]+$/.test(contact_email)) ||
        (contact_phone !== undefined && !/^\+?[0-9]{7,15}$/.test(contact_phone))) return fail(400, "unexpected_insert_fields");
      if (auth.user.email === tenantEmail("directory-write-pending")) {
        return send(403, { code: "42501", message: "private fixture write-grant detail" });
      }
      if (directoryRows.some((row) => row.gym_id === body.gym_id && row.member_number === body.member_number)) {
        return send(409, { code: "23505", message: "private fixture constraint detail" });
      }
      directoryRows.push({ id: randomUUID(), full_name, member_number, gym_id, contact_email, contact_phone,
        status: "active", created_at: fixtureCreatedAt, updated_at: fixtureUpdatedAt });
      response.writeHead(201);
      return response.end();
    }

    if (uri.pathname === "/rest/v1/members" && request.method === "PATCH") {
      counts.memberUpdates++;
      const params = uri.searchParams;
      memberUpdateRequests.push({ params: Object.fromEntries(params), body });
      const gymId = params.get("gym_id")?.split("eq.")[1];
      if (!managesGym(auth, gymId)) return fail(403, "42501");
      if (auth.user.email === tenantEmail("profile-write-pending")) {
        return send(403, { code: "42501", message: "private fixture profile write privilege" });
      }
      const namesOnly = Object.keys(body).join(",") === "full_name" && typeof body.full_name === "string";
      const contactsOnly = Object.keys(body).sort().join(",") === "contact_email,contact_phone"
        && (body.contact_email === null || /^[^\s@]+@[a-z0-9.-]+\.[a-z]+$/.test(body.contact_email))
        && (body.contact_phone === null || /^\+?[0-9]{7,15}$/.test(body.contact_phone));
      if (!request.headers.prefer?.includes("count=exact") || request.headers.prefer?.includes("return=representation")
        || (!namesOnly && !contactsOnly)
        || [...params.keys()].sort().join(",") !== "gym_id,id,status,updated_at" || params.get("status") !== "eq.active") {
        return fail(400, "unexpected_profile_update");
      }
      const member = directoryRows.find((row) => row.gym_id === gymId && params.get("id") === "eq." + row.id
        && row.status === "active" && params.get("updated_at") === "eq." + row.updated_at);
      if (!member || auth.user.email === tenantEmail("profile-edit-race")) {
        response.writeHead(204, { "Content-Range": "*/0" });
        return response.end();
      }
      Object.assign(member, body);
      member.updated_at = "2026-11-28T08:00:00.000Z";
      response.writeHead(204, { "Content-Range": "0-0/1" });
      return response.end();
    }

    if (uri.pathname === "/rest/v1/rpc/record_attendance" && request.method === "POST") {
      attendanceState.calls++;
      if (!managesGym(auth, body.p_gym_id) || auth?.user.is_anonymous) return fail(403, "42501");
      if (Object.keys(body).sort().join(",") !== "p_expected_date,p_gym_id,p_member_id") return fail(400, "unexpected_attendance_payload");
      if (!attendanceState.ready) return fail(404, "PGRST202");
      const zone = settingsRows.get(body.p_gym_id)?.timezone;
      const member = directoryRows.find((row) => row.id === body.p_member_id && row.gym_id === body.p_gym_id && row.status === "active");
      if (!zone || !member) return send(200, "not_eligible");
      const now = new Date();
      const date = calendarDateInZone(zone, now);
      if (date !== body.p_expected_date) return send(200, "date_changed");
      if (attendanceRows.some((row) => row.member_id === member.id && row.gym_id === member.gym_id && row.attendance_date === date)) {
        return send(200, "already_checked_in");
      }
      attendanceRows.push({ member_id: member.id, gym_id: member.gym_id, attendance_date: date, checked_in_at: now.toISOString(),
        timezone: zone, ...(attendanceState.browserMember===member.id ? { session_tracked:true,checked_out_at:null } : {}) });
      return send(200, "recorded");
    }

    if (uri.pathname === "/rest/v1/rpc/attendance_eligible_candidates" && request.method === "POST" && attendanceState.browserMember) {
      if (!managesGym(auth,body.p_gym) || !Array.isArray(body.p_members)) return fail(403,"42501");
      return send(200,directoryRows.filter(row=>row.gym_id===body.p_gym && row.id===attendanceState.browserMember
        && row.status==="active" && body.p_members.includes(row.id)).map(row=>row.id));
    }

    if (uri.pathname === "/rest/v1/rpc/correct_attendance_visit" && request.method === "POST" && attendanceState.browserMember) {
      const { p_gym:gym,p_member:member,p_day:day,p_expected_start:expectedStart,p_expected_end:expectedEnd,
        p_start:start,p_end:end,p_reason:reason }=body;
      if (!managesGym(auth,gym) || member!==attendanceState.browserMember) return fail(403,"42501");
      const row=attendanceRows.find(row=>row.gym_id===gym && row.member_id===member && row.attendance_date===day && row.session_tracked);
      if (!row || row.checked_in_at!==expectedStart || row.checked_out_at!==expectedEnd) return send(200,"stale");
      if (!start.startsWith(day) || !reason.trim() || !end || Date.parse(end)<=Date.parse(start)) return send(200,"invalid");
      attendanceState.correctionRows.push({gym,member,day,evidence:{
        id:randomUUID(),reason,corrected_by_you:true,previous_in:expectedStart,previous_out:expectedEnd,
        revised_in:start,revised_out:end,occurred_at:new Date().toISOString(),
      }});
      Object.assign(row,{checked_in_at:start,checked_out_at:end});
      return send(200,"corrected");
    }

    if (uri.pathname === "/rest/v1/rpc/open_attendance_visits" && request.method === "GET") {
      const gym = uri.searchParams.get("p_gym");
      if (!managesGym(auth, gym)) return fail(403, "42501");
      if (!attendanceState.visitsEnabled) return fail(404, "PGRST202");
      const rows = attendanceRows.filter(row => row.gym_id === gym && row.session_tracked && !row.checked_out_at)
        .map(({ member_id, attendance_date, checked_in_at, timezone }) => {
          const member = directoryRows.find(row => row.id === member_id && row.gym_id === gym);
          return { member_id, attendance_date, checked_in_at, timezone, full_name: member.full_name, member_number: member.member_number };
        });
      return send(200, { enabled: true, grace_days: 0, rows });
    }

    if (uri.pathname === "/rest/v1/rpc/close_attendance_visit" && request.method === "POST") {
      const input = body;
      if (!managesGym(auth, input.p_gym)) return fail(403, "42501");
      if (Object.keys(input).sort().join() !== "p_day,p_expected_start,p_gym,p_member") return fail(400, "unexpected_checkout_scope");
      attendanceState.checkouts++;
      const row = attendanceRows.find(row => row.gym_id === input.p_gym && row.member_id === input.p_member
        && row.attendance_date === input.p_day && row.checked_in_at === input.p_expected_start && row.session_tracked && !row.checked_out_at);
      if (!row) return send(200, "stale");
      row.checked_out_at = new Date().toISOString();
      return send(200, "closed");
    }

    if (uri.pathname === "/rest/v1/rpc/membership_term_balance" && request.method === "GET") {
      const gym = uri.searchParams.get("p_gym");
      if (!managesGym(auth,gym)) return fail(403,"42501");
      const term = assignmentRows.find(row => row.gym_id===gym && row.id===uri.searchParams.get("p_term"));
      if (gym===gymA.id&&billing.term.id===uri.searchParams.get("p_term")) {
        const paid=billing.entries.reduce((sum,e)=>sum+(e.reversal_of?-1n:1n)*BigInt(e.amount_minor),0n);
        return send(200,{recognized:true,due_minor:billing.term.price_minor,
          paid_minor:String(paid),outstanding_minor:String(BigInt(billing.term.price_minor)-paid)});
      }
      return send(200,term ? { recognized:false,due_minor:null,paid_minor:null,outstanding_minor:null } : null);
    }

    if (uri.pathname === "/rest/v1/rpc/admin_term_allocations" && request.method === "GET") {
      const gym=uri.searchParams.get("p_gym");
      const id=uri.searchParams.get("p_term");
      const page=Number(uri.searchParams.get("p_page"));
      if (!managesGym(auth,gym)) return fail(403,"42501");
      if (!Number.isInteger(page) || page<1 || page>10000) return fail(400,"22023");
      if (billing.term.id===id && gym===gymA.id) {
        return send(200,billing.entries.slice().reverse().slice((page-1)*12,(page-1)*12+13)
          .map(row=>({...row,reversed_by:billing.entries.find(entry=>entry.reversal_of===row.id)?.id??null})));
      }
      return send(200,assignmentRows.some(row=>row.id===id && row.gym_id===gym)?[]:null);
    }

    if (uri.pathname === "/rest/v1/attendance") {
      attendanceState.reads++;
      if (!attendanceState.ready && auth?.user.email !== tenantEmail("dashboard-member")) return fail(404, "PGRST205");
      if (attendanceState.failure) return fail(500, "fixture_private_attendance_error");
      const params = uri.searchParams;
      const gymId = params.get("gym_id")?.slice(3);
      const admin = managesGym(auth, gymId);
      const customer = dashboardFor(auth, gymId);
      if ((!admin && !customer) || auth?.user.is_anonymous) return fail(403, "42501");
      const visitFields = "attendance_date,checked_in_at,timezone";
      const isCount = request.method === "HEAD";
      if (isCount && !admin) {
        if (params.getAll("attendance_date").length !== 2) return fail(400,"expected_month_bounds");
        dashboardSummaryReads.push({ kind:"attendance_month",actorId:auth.user.id,gymId });
      }
      const memberFilter = params.get("member_id")?.split("eq.")[1];
      const isLog = admin && !isCount && !memberFilter;
      const logFields = isLog ? ",member_id,member:members!attendance_member_fk!inner(full_name,member_number)" : "";
      const projection = isCount ? "attendance_date" : visitFields + logFields;
      const extended = !isCount && params.get("select") === visitFields + ",session_tracked,checked_out_at" + logFields;
      if ((!extended && params.get("select") !== projection) || (!admin && params.has("member_id")) || !request.headers.prefer?.includes("count=exact")) {
        return fail(400, "unexpected_attendance_projection_or_scope");
      }
      const search = params.get("member.or");
      const quoted = search && /^\(full_name\.imatch\."((?:[^"\\]|\\.)*)",member_number\.imatch\."\1"\)$/.exec(search);
      if (search && (!isLog || !quoted)) return fail(400, "unsafe_attendance_search_grammar");
      const pattern = quoted && new RegExp(quoted[1].replace(/\\(.)/g, "$1"), "iu");
      const dates = params.getAll("attendance_date");
      const matching = attendanceRows.filter((row) => row.gym_id === gymId && (!memberFilter || row.member_id===memberFilter) && dates.every(value =>
        value.startsWith("gte.") ? row.attendance_date >= value.slice(4) :
        value.startsWith("lte.") ? row.attendance_date <= value.slice(4) : row.attendance_date === value.slice(3))
        && (admin || (customer.context.member_id && row.member_id === customer.context.member_id)))
        .map((row) => ({ row, identity: directoryRows.find((member) => member.gym_id === gymId && member.id === row.member_id) }))
        .filter(({ identity }) => (!isLog || identity) && (!pattern || pattern.test(identity.full_name) || pattern.test(identity.member_number)))
        .sort((a, b) => b.row.attendance_date.localeCompare(a.row.attendance_date) || b.row.checked_in_at.localeCompare(a.row.checked_in_at));
      const start = Number(params.get("offset") ?? 0);
      if (attendanceState.delayed) await delay(450);
      return send(200, isCount ? null : matching.slice(start, start + Number(params.get("limit"))).map(({ row, identity }) => ({
        attendance_date: row.attendance_date, checked_in_at: row.checked_in_at, timezone: row.timezone,
        ...(extended ? { session_tracked: Boolean(row.session_tracked), checked_out_at: row.checked_out_at ?? null } : {}),
        ...(isLog ? { member_id: row.member_id, member: { full_name: identity.full_name, member_number: identity.member_number } } : {}),
      })), { "Content-Range": "*/" + matching.length });
    }

    if (uri.pathname === "/rest/v1/members" && request.method === "GET") {
      const params = uri.searchParams;
      const gymId = params.get("gym_id")?.split("eq.")[1];
      const projection = params.get("select");
      if (projection === "id,full_name,member_number" && params.has("id")) {
        if (!managesGym(auth, gymId) || params.get("status") !== "eq.active") return fail(403,"42501");
        return send(200,directoryRows.filter(row=>row.gym_id===gymId && row.status==="active" && params.get("id")==="eq."+row.id)
          .map(({id,full_name,member_number})=>({id,full_name,member_number})));
      }
      if (projection === "contact_email,contact_phone") {
        if (!managesGym(auth, gymId)) return fail(403, "42501");
        if (auth.user.email !== tenantEmail("directory-advanced")) return fail(400, "42703");
        if ([...params.keys()].sort().join(",") !== "gym_id,id,select") return fail(400, "unexpected_contact_projection");
        return send(200, directoryRows.filter(row => row.gym_id === gymId && params.get("id") === "eq." + row.id)
          .map(row => ({ contact_email:row.contact_email ?? null, contact_phone:row.contact_phone ?? null })));
      }
      if (params.has("id")) counts.memberProfiles++;
      else counts.members++;
      if (!managesGym(auth, gymId)) return fail(403, "42501");
      if (projection === "id" && [...params.keys()].sort().join(",") === "gym_id,member_number,select") {
        return send(200, directoryRows.filter(row => row.gym_id === gymId && params.get("member_number") === "eq." + row.member_number).map(({ id }) => ({ id })));
      }
      if (auth.user.email === tenantEmail("profile-read-pending") && projection?.startsWith("id,")) {
        return send(403, { code: "42501", message: "private fixture profile read privilege" });
      }
      if (params.has("id")) {
        if (projection !== "id,gym_id,full_name,member_number,status,created_at,updated_at"
          || [...params.keys()].sort().join(",") !== "gym_id,id,select") return fail(400, "unexpected_profile_projection");
        return send(200, directoryRows.filter((row) => row.gym_id === gymId && params.get("id") === "eq." + row.id));
      }
      directoryRequests.push(Object.fromEntries(params));
      if (auth.user.email === tenantEmail("directory-grant-missing")) {
        return send(403, { code: "42501", message: "private members grant detail" });
      }
      if (auth.user.email === tenantEmail("directory-error")) {
        return send(500, { code: "fixture_outage", message: "private members provider detail" });
      }
      const offset = Number(params.get("offset"));
      const candidateLookup = projection === "id,full_name,member_number" && params.get("limit") === "8" && params.get("status") === "eq.active";
      const order = params.get("order");
      if (!candidateLookup && (!/^(id,)?full_name,member_number,status$/.test(projection ?? "")
        || !["full_name.asc,member_number.asc", "full_name.desc,member_number.asc", "member_number.asc"].includes(order)
        || params.get("limit") !== "21" || !params.has("offset") || !Number.isSafeInteger(offset) || offset < 0)) {
        return fail(400, "unexpected_directory_projection");
      }
      const status = params.get("status")?.split("eq.")[1];
      const rawSearch = params.get("or");
      const quoted = rawSearch && /^\(full_name\.imatch\."((?:[^"\\]|\\.)*)",member_number\.imatch\."\1"\)$/.exec(rawSearch);
      if (rawSearch && !quoted) return fail(400, "unsafe_search_grammar");
      const search = quoted && new RegExp(quoted[1].replace(/\\(.)/g, "$1"), "iu");
      return send(200, directoryRows.filter((row) => row.gym_id === gymId && (!status || row.status === status)
        && (!search || search.test(row.full_name) || search.test(row.member_number)))
        .sort((a, b) => (order === "member_number.asc" ? 0 : (order?.startsWith("full_name.desc") ? -1 : 1)
          * a.full_name.localeCompare(b.full_name)) || a.member_number.localeCompare(b.member_number))
        .slice(offset, offset + (candidateLookup ? 8 : 21))
        .map(({ id, full_name, member_number, status }) => ({
          ...(projection.startsWith("id,") ? { id } : {}), full_name, member_number, status,
        })));
    }

    fail(404, "unexpected_test_endpoint");
  });
  origin = "http://127.0.0.1:" + await listen(server);
  return { server, origin, counts, directoryRequests, directoryRows, memberPayloads, memberUpdateRequests, settingsRows, planRows,
    assignmentRows, assignmentState, dashboardRequests, dashboardContexts, attendanceRows, attendanceState, trainerAssignments, trainerState, trainerWorkloads, workouts, classes, billing, reports, platform, crm, retention, branding,
    communicationInboxCalls, dashboardSummaryReads, trainerBriefReads, notifications, onboarding, emailChanges,
    confirmEmailChange(userId, side) {
      const pending = emailChanges.get(userId);
      assert(pending && ["old", "new"].includes(side));
      pending[side] = true;
      if (pending.old && pending.new && pending.user.email !== pending.email) {
        const fixture = tenantFixtures.get(pending.user.email);
        assert(fixture && !tenantFixtures.has(pending.email));
        tenantFixtures.delete(pending.user.email);
        tenantFixtures.set(pending.email, fixture);
        pending.user.email = pending.email;
      }
    },
    tenantId(name) { return tenantFixtures.get(tenantEmail(name)).id; },
    setBrowserAvailability(fixture) { browserAvailability=fixture; },
    holdAccount(name) { applicationHolds.add(this.tenantId(name)); },
    restoreAccount(name) { applicationHolds.delete(this.tenantId(name)); },
    get recoveryLink() { return recoveryLink; },
    revoke(name) { tenantFixtures.get(tenantEmail(name)).rows[0].status = "revoked"; },
    suspend(name) {
      const membership = tenantFixtures.get(tenantEmail(name)).rows[0];
      membership.gyms = { ...membership.gyms, status: "suspended" };
    } };
}

function createBrowser(origin, fetch) {
  const cookies = new Map();
  return {
    async request(path, form, extraHeaders) {
      const headers = { ...extraHeaders, Cookie: [...cookies].map(([name, value]) => name + "=" + value).join("; ") };
      if (form) headers.Origin = origin;
      const response = await fetch(new URL(path, origin), { method: form ? "POST" : "GET", headers,
        body: form, redirect: "manual", signal: AbortSignal.timeout(90000) });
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

function formData(page, fields, submitLabel) {
  const form = [...page.body.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)]
    .map((match) => match[1])
    .find((content) => (!submitLabel || content.includes(submitLabel)) && Object.keys(fields).every((name) => content.includes('name="' + name + '"')));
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

function demoLedgerMoney({ term, entries, recognized }, from, to) {
  const period = entries.filter(entry => entry.recorded_on >= from && entry.recorded_on <= to);
  const receipts = period.filter(entry => !entry.reversal_of);
  const reversals = period.filter(entry => entry.reversal_of);
  const sum = rows => rows.reduce((amount, entry) => amount + BigInt(entry.amount_minor), 0n);
  const gross = sum(receipts);
  const reversed = sum(reversals);
  const billed = recognized && term.starts_on <= to;
  if (!billed && !period.length) return [];
  const paidToDate = entries.filter(entry => entry.recorded_on <= to)
    .reduce((amount, entry) => amount + BigInt(entry.amount_minor) * (entry.reversal_of ? -1n : 1n), 0n);
  const price = BigInt(term.price_minor);
  return [{ currency: term.currency, digits: term.currency_minor_digits, gross: String(gross), reversed: String(reversed),
    net: String(gross - reversed), cash: String(sum(receipts.filter(entry => entry.method === "cash"))),
    bank: String(sum(receipts.filter(entry => entry.method === "bank_transfer"))), reversal_count: reversals.length,
    terms: Number(billed), billed: billed ? String(price) : "0", outstanding: billed ? String(price - paidToDate) : "0",
    partial: Number(billed && paidToDate > 0n && paidToDate < price), settled: Number(billed && paidToDate === price) }];
}

function loopbackEnvironment() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    !/^(?:NEXT_PUBLIC_|SUPABASE_|STUDIO_|PG[A-Z]|DATABASE_URL$|APP_ORIGIN$|NEXT_FONT_GOOGLE_MOCKED_RESPONSES$)/i.test(name)));
}

export { demoLedgerMoney, fakeAuth, fixturePassword, gymA, gymB, suspendedGym, emptyGym, loopbackEnvironment, portal, tenantEmail };

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) test("Studio Precision authentication and authorization through Next.js and Supabase SSR", { timeout: integrationTimeoutMs }, async (t) => {
  const diagnosticsFile = process.env.STUDIO_INTEGRATION_DIAGNOSTICS;
  const diagnostics = integrationDiagnostics(diagnosticsFile);
  const fixtureShutdown = new AbortController();
  const onAbort = () => diagnostics.emit("parent_abort", { outstandingRequests: diagnostics.outstanding() });
  t.signal.addEventListener("abort", onAbort, { once: true });
  diagnostics.emit("suite_start", { parentTimeoutMs: integrationTimeoutMs });
  if (process.env.STUDIO_INTEGRATION_ISOLATED === "1" || process.env.GITHUB_ACTIONS === "true") {
    assert(globalThis[Symbol.for("studio.integration.loopback")] && diagnosticsFile, "Guarded integration must preload the loopback transport and enable diagnostics");
  }
  const auth = await fakeAuth();
  t.after(async () => {
    t.signal.removeEventListener("abort", onAbort);
    diagnostics.emit("fixture_shutdown", { outstandingRequests: diagnostics.outstanding() });
    fixtureShutdown.abort();
    const closed = new Promise((resolve) => auth.server.close(resolve));
    auth.server.closeAllConnections();
    await closed;
  });
  const portProbe = createServer();
  const port = await listen(portProbe);
  const origin = "http://127.0.0.1:" + port;
  await new Promise((resolve) => portProbe.close(resolve));
  assert.match(auth.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const fetch = (url, init = {}) => {
    assert.equal(new URL(url).origin, origin, "Integration requests must target the local application fixture");
    const signals = [t.signal, fixtureShutdown.signal, init.signal ?? AbortSignal.timeout(90_000)];
    const signal = AbortSignal.any(signals);
    signal.throwIfAborted();
    return globalThis.fetch(url, { ...init, signal });
  };
  const browser = (url) => createBrowser(url, fetch);
  const scenario = (name, run) => diagnostics.scenario(t, name, run);

  // An ignored checkout resolves the installed dependencies through its parent.
  // Each run still has its own sources, environment, build output and ports.
  const repo = await realpath(project);
  const scratch = join(repo, ".cache");
  await mkdir(scratch, { recursive: true });
  assert.equal(await realpath(scratch), scratch, "Integration scratch directory must be inside the repository");
  const workspace = await mkdtemp(join(scratch, "auth-integration-"));
  let app;
  let stoppingApp = false;
  t.after(async () => {
    stoppingApp = true;
    if (app && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, "exit");
      app.kill();
      await exited;
    }
    await diagnostics.compileTrace(join(workspace, ".next", "dev", "trace"));
    if (dirname(await realpath(workspace)) === scratch) {
      await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    diagnostics.finish();
  });
  await Promise.all(["src", "public", "package.json", "package-lock.json", "tsconfig.json"].map((file) =>
    cp(join(project, file), join(workspace, file), { recursive: true })));
  await cp(join(project, "next.config.ts"), join(workspace, "project-next-config.ts"));
  // Keep the project's normal Turbopack pipeline, including the Tailwind loader.
  await writeFile(join(workspace, "next.config.ts"), `
    import config from "./project-next-config";
    export default {
      ...config,
      agentRules: false,
      // This checkout is discarded after the run, so a disk cache cannot be reused.
      experimental: { ...config.experimental, turbopackFileSystemCacheForDev: false, turbopackSourceMaps: false, workerThreads: true },
      turbopack: { ...config.turbopack, root: ${JSON.stringify(repo)} },
    };
  `);
  const fonts = join(workspace, "auth-test-fonts.cjs");
  // Turbopack serializes this map before resolving the two layout fonts.
  await writeFile(fonts, `
    module.exports = {
      "https://fonts.googleapis.com/css2?family=Manrope:wght@200..800&display=swap":
        "@font-face { font-family: 'Manrope'; src: local(Arial); }",
      "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital,wght@0,400;1,400&display=swap":
        "@font-face { font-family: 'Instrument Serif'; src: local(Arial); }",
    };
  `);

  diagnostics.emit("fixture_spawn");
  app = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--turbopack", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: workspace,
    env: { ...loopbackEnvironment(), NODE_ENV: "development", STUDIO_LOCAL_ONBOARDING: "1", STUDIO_PAYMENT_SIMULATOR: "0", STUDIO_EXERCISE_MEDIA: "0",
      STUDIO_ACCOUNT_EMAIL_CHANGE: "verified-dual-confirmation",
      NEXT_TELEMETRY_DISABLED: "1", APP_ORIGIN: origin,
      NEXT_FONT_GOOGLE_MOCKED_RESPONSES: fonts,
      NEXT_PUBLIC_SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_loopback_test" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let appLog = "";
  app.once("exit", (code, signal) => {
    diagnostics.emit("fixture_exit", { code, expected: stoppingApp, outstandingRequests: diagnostics.outstanding() });
    if (!stoppingApp) t.diagnostic(`Local Next.js fixture exited before cleanup (code ${code}, signal ${signal})\n${appLog}`);
  });
  for (const stream of [app.stdout, app.stderr]) {
    stream.on("data", (chunk) => { appLog = (appLog + chunk.toString()).slice(-12000); });
    if (diagnosticsFile) createInterface({ input: stream, crlfDelay: Infinity }).on("line", (line) => {
      if (/^STUDIO_INTEGRATION_(?:EGRESS_DENIED|REGISTRY_BLOCKED)$/.test(line)) process.stderr.write(`${line}\n`);
      diagnostics.compile(line);
    });
  }
  let fixtureLoginPage;
  for (let attempt = 0; ; attempt++) {
    if (app.exitCode !== null || attempt === 120) assert.fail(appLog || "Next.js did not start");
    let response;
    try {
      response = await fetch(origin + "/login", { signal: AbortSignal.timeout(90000) });
    } catch (error) {
      // Retry only while the listener starts. A slow compile must finish once.
      if (error.cause?.code !== "ECONNREFUSED") throw error;
      await delay(250);
      continue;
    }
    assert.equal(response.status, 200, appLog);
    fixtureLoginPage = { body: await response.text() };
    diagnostics.emit("fixture_ready");
    break;
  }

  await scenario("protects direct access and serves the public landing and access request", async () => {
    const fresh = browser(origin);
    assertRedirect(await fresh.request("/account"), "/login?status=session-required");
    assertRedirect(await fresh.request("/profile"), "/login?status=session-required");
    assertRedirect(await fresh.request("/update-password"), expiredPath);
    const landing = await fresh.request("/");
    assert.equal(landing.status, 200);
    assert.equal(landing.headers.get("location"), null);
    assert.match(landing.headers.get("cache-control"), /\bno-store\b/);
    assert.match(landing.headers.get("content-security-policy"), /base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'/);
    assert.equal(landing.headers.get("referrer-policy"), "same-origin");
    assert.equal(landing.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
    assert.match(landing.body, /A better way to/);
    assert.match(landing.body, /A workspace for each role/);
    assert.match(landing.body, /href="\/login"/);
    assert.doesNotMatch(landing.body, /href="\/signup"|Preview data|Good morning, Amina|1,248|48\.2K|Aster Studio/);
    const signup = await fresh.request("/signup");
    assert.equal(signup.status, 200);
    assert.ok(signup.body.includes("Onboarding preview"));
  });

  await scenario("validates credentials, sets private cookies, and signs out", async () => {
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
    const marker = (response) => response.headers.getSetCookie().map(cookie => cookie.match(/^studio-session-change=([a-f0-9-]{36});/i)?.[1]).find(Boolean);
    assert.ok(marker(signedIn), "Sign-in publishes an opaque browser recheck marker");

    const account = await visitor.request("/account");
    assert.match(account.body, /You.re signed in/);
    assert.match(account.body, /studio-auth@example\.test/);
    assert.match(account.headers.get("cache-control"), /private|no-store/);
    assertRedirect(await visitor.request("/update-password"), expiredPath);
    const signedOut = await visitor.request("/account", formData(account, {}));
    assertRedirect(signedOut, "/login?status=signed-out");
    assert.ok(marker(signedOut), "Sign-out publishes a new browser recheck marker");
    assert.notEqual(marker(signedIn), marker(signedOut));
    assert.equal(auth.counts.logout, 1);
    assertRedirect(await visitor.request("/account"), "/login?status=session-required");
  });

  await scenario("refreshes an expired token and forwards the replacement cookie", async () => {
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

  await scenario("requests a private recovery link, checks PKCE and purpose, and resets the password", async () => {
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
    const profileReads = auth.counts.dataRequests;
    assertRedirect(await requester.request("/profile"), "/update-password");
    assert.equal(auth.counts.dataRequests, profileReads);
    assertRedirect(await requester.request("/?next=/platform"), "/update-password");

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
    // Reuse the anonymous form markup from this same server. Each synthetic
    // account still signs in through the real action with a fresh cookie jar.
    assertRedirect(await visitor.request("/login", formData(fixtureLoginPage, {
      email: tenantEmail(name), password: fixturePassword,
    })), "/account");
    return visitor;
  }

  await scenario("verifies a local owner before provisioning exactly one tenant", async () => {
    const owner=browser(origin);
    const ownerPath="/signup/owner";
    const signup=await owner.request(ownerPath);
    assert.match(signup.body,/Register your gym/);
    const profile={owner:"Synthetic Owner",displayName:"Local Onboarding QA",slug:"local-onboarding-qa",timezone:"UTC",currency:"USD",confirm:"yes"};
    const fields={...profile,email:tenantEmail("onboarding-owner"),password:fixturePassword};
    const forged=formData(signup,fields);
    forged.set("role","super_admin");
    assert.match((await owner.request(ownerPath,forged)).body,/Enter a valid email/);
    assert.equal(auth.onboarding.pending.size,0);
    const requested=await owner.request(ownerPath,formData(signup,fields));
    assert.match(requested.body,/open its verification link/);
    assert.equal(auth.onboarding.gyms.size,0);
    const foreignBrowser=browser(origin);
    assertRedirect(await foreignBrowser.request("/auth/verify-owner?code=owner-verify-fixture"),ownerPath+"?verification=failed");
    assertRedirect(await owner.request("/auth/verify-owner?code=owner-verify-fixture&next=https://example.test"),ownerPath+"/setup");
    const setup=await owner.request(ownerPath+"/setup");
    assert.match(setup.body,/Create your workspace/);
    assert.match(setup.body,/name="displayName"[^>]*value="Local Onboarding QA"/);
    assertRedirect(await owner.request(ownerPath+"/setup",formData(setup,profile)),"/account");
    assertRedirect(await owner.request(ownerPath+"/setup",formData(setup,{...profile,slug:"discarded-on-replay"})),"/account");
    assert.equal(auth.onboarding.gyms.size,1);
    assert.match((await owner.request("/account")).body,/Local Onboarding QA/);
    assertRedirect(await owner.request("/auth/verify-owner?code=owner-verify-fixture"),ownerPath+"?verification=failed");
  });

  await scenario("issues a tenant-bound invitation through the synthetic mailbox and explicitly links the intended member", async () => {
    const admin=await signInTenant("gym-admin");
    const foreign=await signInTenant("other-admin");
    const invitee=await signInTenant("onboarding-invitee");
    const invitations=portal(gymA,"admin")+"/invitations";
    const path=invitations+"?member="+activeMember.id;
    const page=await admin.request(path);
    assert.match(page.body,/Tenant invitations/);
    assert.match(page.body,/Link to/);
    const fields={email:tenantEmail("onboarding-invitee"),role:"member",member:activeMember.id};
    const hostile=formData(page,fields);
    hostile.set("member",foreignMember.id);
    assert.match((await admin.request(path,hostile)).body,/make sure the selected member is active and unlinked/);
    assert.equal(auth.onboarding.invitations.size,0);
    const issued=await admin.request(path,formData(page,fields));
    assert.match(issued.body,/Invitation sent to the synthetic mailbox/);
    assert.equal(auth.onboarding.delivery.size,1);
    const raw=[...auth.onboarding.delivery.values()][0].split("#")[1];
    const listing=await admin.request(invitations);
    assert(!listing.body.includes(raw));
    assert.doesNotMatch(listing.body,/token_digest/);
    const joinPath="/signup/join";
    const unrelated=await foreign.request(joinPath);
    assert.match((await foreign.request(joinPath,formData(unrelated,{token:raw,name:"Wrong identity"}))).body,/invitation is unavailable/);
    const join=await invitee.request(joinPath);
    assertRedirect(await invitee.request(joinPath,formData(join,{token:raw,name:"Local Invitee"})),"/account");
    assertRedirect(await invitee.request(joinPath,formData(join,{token:raw,name:"Local Invitee"})),"/account");
    assert.equal(auth.directoryRows.find(row=>row.id===activeMember.id).user_id,auth.tenantId("onboarding-invitee"));
    assert.match((await invitee.request("/account")).body,new RegExp(gymA.name));
  });

  await scenario("creates an invited account only with a valid invitation and completes it after email verification", async () => {
    const admin = await signInTenant("gym-admin");
    const visitor = browser(origin);
    const joinPath = "/signup/join";
    const invitePath = portal(gymA,"admin") + "/invitations";
    const invitation = await admin.request(invitePath);
    const email = tenantEmail("new-invitee");
    assert.match((await admin.request(invitePath,formData(invitation,{ email,role:"trainer" }))).body,
      /Invitation sent to the synthetic mailbox/);
    const invite = [...auth.onboarding.invitations.values()].find(row => row.email === email);
    const raw = auth.onboarding.delivery.get(invite.id).split("#")[1];
    const page = await visitor.request(joinPath);
    const form = value => formData(page,{ token:raw, name:"New Trainer", email:value, password:fixturePassword });
    const before = await visitor.request(joinPath, form(tenantEmail("wrong-new-invitee")));
    assert.match(before.body,/If this invitation can be used/);
    assert.equal(auth.onboarding.pending.has("invited-verify-fixture"),false);
    const signup = await visitor.request(joinPath,form(email));
    assert.match(signup.body,/If this invitation can be used/);
    assert.doesNotMatch(signup.body,new RegExp(raw));
    assert.ok(signup.headers.getSetCookie().some(header => /^studio-local-invitation-proof=/.test(header) && /HttpOnly/i.test(header)));
    assert.equal(invite.accepted_at,null);
    assertRedirect(await visitor.request("/account"),"/login?status=session-required");
    const callback = "/auth/verify-tenant?code=invited-verify-fixture";
    assertRedirect(await browser(origin).request(callback),joinPath+"?verification=failed");
    assertRedirect(await visitor.request(callback+"&next=https://example.test"),"/account");
    assert.ok(invite.accepted_at);
    assert.match((await visitor.request("/account")).body,new RegExp(gymA.name));
    assertDenied(await visitor.request(portal(gymA,"admin")),gymA);
    assertRedirect(await visitor.request(callback),joinPath+"?verification=failed");
  });

  function assertDenied(result, inaccessibleGym) {
    assert.ok(result.body.includes("Workspace access denied"));
    assert.ok(!result.body.includes(inaccessibleGym.name));
    assert.ok(!result.body.includes('id="role-heading"'));
  }

  await scenario("requires fresh account proof and keeps the address unchanged until both synthetic confirmations", async () => {
    const account = await signInTenant("email-change");
    const stale = await signInTenant("email-change-stale");
    const enrolled = await signInTenant("platform-operator");
    const profile = await account.request("/profile");
    const form = (page, email) => formData(page, { email }, "Request email change");
    assert.match(profile.body, /Change sign-in email/);
    const invalid = form(profile,"not-an-email");
    assert.match((await account.request("/profile",invalid)).body, /Enter a valid new email address/);
    const email = "confirmed-email@example.test";
    const stalePage = await stale.request("/profile");
    assert.match((await stale.request("/profile",form(stalePage,email))).body, /Sign in again/);
    const enrolledPage = await enrolled.request("/profile");
    assert.match((await enrolled.request("/profile",form(enrolledPage,email))).body, /complete your enrolled MFA/);
    assert.equal(auth.emailChanges.size,0);

    const signedOut = await browser(origin).request("/profile",form(profile,email));
    assertRedirect(signedOut,"/login?status=session-required");
    assert.equal(auth.emailChanges.size,0);
    assert.match((await account.request("/profile",form(profile,email))).body, /Confirmation requested/);
    const id = auth.tenantId("email-change");
    const pending = auth.emailChanges.get(id);
    assert.equal(pending.email,email);
    const target = new URL(pending.redirect);
    assert.equal(target.origin,origin);
    assert.equal(target.pathname,"/auth/email-change/return");
    assert.match((await account.request("/profile")).body, /email-change@example\.test/);
    auth.confirmEmailChange(id,"old");
    assert.match((await account.request("/profile")).body, /email-change@example\.test/);
    auth.confirmEmailChange(id,"new");
    const returned = await account.request("/auth/email-change/return?code=synthetic&next=https://example.test");
    assert.equal(returned.status,303);
    assert.equal(returned.headers.get("location"),"/profile");
    assert.equal(returned.headers.get("set-cookie"),null);
    assert.match((await account.request("/profile")).body, /confirmed-email@example\.test/);
    assert.match((await account.request(portal(gymA,"admin"))).body, /Aster Studio/);
  });

  await scenario("edits an account profile only through the signed-in identity", async () => {
    const path = "/profile";
    const admin = await signInTenant("gym-admin");
    const other = await signInTenant("other-admin");
    const initial = await admin.request(path);
    assert.equal(initial.status, 200);
    assert.match(initial.headers.get("cache-control"), /\bno-store\b/);
    assert.match(initial.body, /Email verified/);
    const fields = { fullName: "  Synthetic Profile  ", phone: "  +92 300 1234567  " };
    const beforeInvalid = auth.counts.dataRequests;
    const invalid = await admin.request(path, formData(initial, { fullName: " ", phone: "invalid" }));
    assert.match(invalid.body, /Enter your display name/);
    assert.match(invalid.body, /Enter a phone number/);
    const forged = formData(initial, fields);
    forged.append("role", "gym_admin");
    forged.append("user_id", randomUUID());
    assert.match((await admin.request(path, forged)).body, /Could not save your profile/);
    assert.equal(auth.counts.dataRequests, beforeInvalid);
    const saved = await admin.request(path, formData(initial, fields));
    assert.match(saved.body, /Your profile was saved/);
    const reloaded = await admin.request(path);
    assert.match(reloaded.body, /value="Synthetic Profile"/);
    assert.match(reloaded.body, /value="\+92 300 1234567"/);
    assert.doesNotMatch((await other.request(path)).body, /Synthetic Profile|1234567/);
    const updated = await admin.request(path, formData(reloaded, { fullName: "Updated Synthetic Profile", phone: "" }));
    assert.match(updated.body, /Your profile was saved/);
    assert.doesNotMatch((await admin.request(path)).body, /1234567/);
    assertRedirect(await browser(origin).request(path, formData(initial, fields)), "/login?status=session-required");
  });

  await scenario("routes verified root sessions to a single workspace or the authorized selector", async () => {
    const home = async (visitor, destination, path = "/", headers) => {
      const result = await visitor.request(path, undefined, headers);
      assert.equal(result.status, 307);
      assert.match(result.headers.get("cache-control"), /private.*no-store/);
      const location = result.headers.get("location");
      assert.ok(location);
      assert.equal(new URL(location, origin).href, origin + destination);
      assert.ok(["", destination, location].includes(result.body), "The redirect body contains only the destination, if present");
    };
    for (const [name, role] of [["gym-admin", "admin"], ["trainer", "trainer"], ["member", "member"]]) {
      const visitor = await signInTenant(name);
      await home(visitor, portal(gymA, role), "/?next=https://outside.example&gymId=" + gymB.id,
        { "X-Forwarded-Host": "outside.example" });
      assertDenied(await visitor.request(portal(gymB, role)), gymB);
    }

    const multiple = await signInTenant("multiple");
    await home(multiple, "/account");
    const selector = await multiple.request("/account");
    assert.match(selector.body, /Choose a workspace/);
    assert.ok(selector.body.includes(portal(gymA, "admin")) && selector.body.includes(portal(gymB, "trainer")));

    const operator = await signInTenant("platform-operator");
    await home(operator, "/platform");
    const mfa = await operator.request("/platform");
    assert.match(mfa.body, /Verify your identity/);
    assert.doesNotMatch(mfa.body, /Total gyms/);
    assertRedirect(await operator.request("/platform", formData(mfa, { code: "123456" })), "/platform");
    await home(operator, "/platform");
    assert.match((await operator.request("/platform")).body, /Total gyms/);
    assertDenied(await operator.request(portal(gymA, "admin")), gymA);

    const hybrid = await signInTenant("platform-hybrid");
    await home(hybrid, "/account");
    const hybridSelector = await hybrid.request("/account");
    assert.ok(hybridSelector.body.includes(portal(gymB, "member")) && hybridSelector.body.includes('href="/platform"'));
    assert.match((await hybrid.request("/platform")).body, /Verify your identity/);

    const revoked = await signInTenant("root-revocable");
    await home(revoked, portal(gymA, "admin"));
    auth.revoke("root-revocable");
    await home(revoked, "/account");
    assertDenied(await revoked.request(portal(gymA, "admin")), gymA);

    const suspended = await signInTenant("root-suspendable");
    await home(suspended, portal(gymA, "member"));
    auth.suspend("root-suspendable");
    await home(suspended, "/account");
    assertDenied(await suspended.request(portal(gymA, "member")), gymA);

    await home(await signInTenant("unassigned"), "/account");
    await home(await signInTenant("tables-missing"), "/account");
    const anonymous = await signInTenant("anonymous-auth");
    const readsBefore = auth.counts.dataRequests;
    assert.equal((await anonymous.request("/")).status, 200);
    assert.equal(auth.counts.dataRequests, readsBefore);
  });

  await scenario("denies existing sessions on application-wide hold and restores only verified gym access", async () => {
    const name = "multiple";
    const visitor = await signInTenant(name);
    assert.equal((await visitor.request("/account")).status, 200);
    const before = auth.counts.applicationGateReads;
    auth.holdAccount(name);
    try {
      for (const path of ["/", "/account", "/profile", portal(gymA, "admin"), portal(gymB, "trainer")]) {
        const result = await visitor.request(path);
        assert.match(result.headers.get("location") ?? result.body, /\/login\?status=application-suspended/);
      }
      assert.ok(auth.counts.applicationGateReads > before, "App rechecks the existing session against the current hold");
    } finally {
      auth.restoreAccount(name);
    }
    assert.match((await visitor.request("/account")).body, /Choose a workspace/);
    assertDenied(await visitor.request(portal(gymA, "member")), gymA);
  });

  function assertPortal(result, gym, role, heading = role === "Gym Admin" ? gym.name : role) {
    assert.equal(result.status, 200);
    assert.ok(result.body.includes(gym.name));
    assert.ok(result.body.includes('id="role-heading">' + heading + "</h1>"));
    assert.ok(result.body.includes(">Sign out</button>"));
  }

  await scenario("protects direct portal requests and permits the active Gym Admin role", async () => {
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

  await scenario("shows only the authorized gym's workspace counts and omits unavailable metrics", async () => {
    const countsIn = (page) => Object.fromEntries(Array.from(page.body.replace(/<script[\s\S]*?<\/script>/g,"").replaceAll("<!-- -->","")
      .matchAll(/<dd\b[^>]*\bdata-workspace-metric="([^"]+)"[^>]*>([\d,]+)<\/dd>/g),([,label,value])=>[decodeAttribute(label),value]));
    const gymUrl = portal(gymA, "admin");
    const admin = await signInTenant("directory-admin");
    const before = await admin.request(gymUrl);
    assertPortal(before, gymA, "Gym Admin");
    assert.match(before.body, /Gym Admin workspace/);
    for (const section of ["attendance", "members", "membership-plans", "settings"]) {
      assert.ok(before.body.includes(`href="${gymUrl}/${section}"`));
    }
    assert.doesNotMatch(before.body, /Today’s check-ins|Gym-local date/);
    assert.equal(countsIn(before)["Active plans"], "0");

    const zone = "Asia/Karachi";
    const date = calendarDateInZone(zone);
    const oldSettings = auth.settingsRows.get(gymA.id);
    const attendanceCount = auth.attendanceRows.length;
    const planCount = auth.planRows.length;
    const attendanceReady = auth.attendanceState.ready;
    auth.settingsRows.set(gymA.id, { ...oldSettings, timezone: zone });
    auth.attendanceState.ready = true;
    auth.attendanceRows.push(
      { gym_id: gymA.id, member_id: activeMember.id, attendance_date: date, checked_in_at:new Date().toISOString(),timezone:zone },
      { gym_id: gymA.id, member_id: activeMember.id, attendance_date: "2020-01-01",checked_in_at:"2020-01-01T11:00:00Z",timezone:zone },
      { gym_id: gymB.id, member_id: foreignMember.id, attendance_date: date,checked_in_at:new Date().toISOString(),timezone:zone },
    );
    auth.planRows.push({ gym_id: gymA.id, status: "active" }, { gym_id: gymA.id, status: "inactive" }, { gym_id: gymB.id, status: "active" });
    try {
      const ready = await admin.request(gymUrl);
      assert.ok(ready.body.includes(`dateTime="${date}"`));
      assert.deepEqual(countsIn(ready), { "Today’s check-ins": "1", "Total members": "24", "Active plans": "1",
        "Active member records":"24","Members with active terms":"9","Expired memberships":"4","Expiring in 14 days":"3",
        "Active trainers":"2","New members this month":"6" });
      assert.match(ready.body,/Recent registrations/);
      assert.match(ready.body,/Most-used current plans/);
      assert.match(ready.body,/Fixture strength plan/);
      assert.match(ready.body,/Today’s attendance log/);
      assert.match(ready.body,/Selected-period activity/);
      assert.match(ready.body,/Outstanding through period close/);
      const limited = await signInTenant("directory-grant-missing");
      const partial = await limited.request(gymUrl);
      assert.doesNotMatch(partial.body,/Recent registrations|Most-used current plans/);
      assert.doesNotMatch(partial.body, /Total members|42501/);
      assert.equal(countsIn(partial)["Active plans"], "1");
      assert.ok(partial.body.includes(`href="${gymUrl}/members"`));
    } finally {
      if (oldSettings) auth.settingsRows.set(gymA.id, oldSettings);
      else auth.settingsRows.delete(gymA.id);
      auth.attendanceState.ready = attendanceReady;
      auth.attendanceRows.length = attendanceCount;
      auth.planRows.length = planCount;
    }
  });

  await scenario("rejects a signed anonymous Auth identity before querying any membership", async () => {
    const visitor = await signInTenant("anonymous-auth");
    const before = auth.counts.membership;
    assertRedirect(await visitor.request("/account"), "/login?status=session-required");
    assertRedirect(await visitor.request(portal(gymA, "admin")), "/login?status=session-required");
    assert.equal(auth.counts.membership, before);
  });

  await scenario("prevents role switching regardless of user metadata and enables each assigned portal", async () => {
    const trainer = await signInTenant("trainer");
    const requestsBefore = auth.counts.dataRequests;
    const membershipsBefore = auth.counts.membership;
    const attendanceBefore = auth.attendanceState.reads;
    const brandingBefore = auth.counts.brandingReads;
    const inboxBefore = auth.communicationInboxCalls.length;
    const summaryBefore = auth.dashboardSummaryReads.length;
    const briefBefore = auth.trainerBriefReads.length;
    const trainerId = auth.tenantId("trainer");
    auth.workouts.workout_templates.push(
      { id:randomUUID(),gym_id:gymA.id,author_id:trainerId,name:"Recent coaching template",updated_at:new Date().toISOString() },
      { id:randomUUID(),gym_id:gymA.id,author_id:auth.tenantId("workout-trainer"),name:"Other coach template",updated_at:new Date().toISOString() },
    );
    const start = new Date(Date.now()+86_400_000).toISOString();
    const trainerSession = { id:randomUUID(),type_id:randomUUID(),gym_id:gymA.id,trainer:trainerId,title:"Confirmed coaching session",
      description:"",instructor:"Jordan",timezone:"Asia/Karachi",starts_at:start,ends_at:new Date(Date.now()+90_000_000).toISOString(),
      capacity:6,revision:1,cancelled_at:null,status:"Scheduled",instructor_available:true,
      local_start:start.slice(0,16),booked:0,editable:false,own_booking:null,eligible:false };
    auth.classes.sessions.push(trainerSession,{...trainerSession,id:randomUUID(),trainer:auth.tenantId("class-trainer"),title:"Other coach session"});
    let trainerPage;
    try {
      trainerPage = await trainer.request(portal(gymA, "trainer"));
    } finally {
      auth.workouts.workout_templates.splice(-2);
      auth.classes.sessions.splice(-2);
    }
    assertPortal(trainerPage, gymA, "Trainer", "Good to see you, Jordan");
    assert.match(trainerPage.body, /Assigned members/);
    assert.match(trainerPage.body, /No assigned members yet/);
    assert.match(trainerPage.body, /Recent coaching template/);
    assert.match(trainerPage.body, /Confirmed coaching session/);
    assert.doesNotMatch(trainerPage.body, /Other coach template|Other coach session/);
    assert.doesNotMatch(trainerPage.body, /Strength fundamentals|Preview data/);
    assertDenied(await trainer.request(portal(gymA, "admin") + "?role=gym_admin"), gymA);
    assertDenied(await trainer.request(portal(gymA, "member")), gymA);

    const member = await signInTenant("member");
    const attendanceReady=auth.attendanceState.ready;
    auth.attendanceState.ready=true;
    let memberPage;
    try {
      memberPage=await member.request(portal(gymA, "member"));
    } finally {
      auth.attendanceState.ready=attendanceReady;
    }
    assertPortal(memberPage, gymA, "Member", "Welcome back, Riley");
    assert.match(memberPage.body, /Membership overview/);
    assert.match(memberPage.body, /Member tools/);
    assert.doesNotMatch(memberPage.body, /Fitness progress|Data pending/);
    assert.doesNotMatch(memberPage.body, /Monthly studio and group training plan|Preview data/);
    assertDenied(await member.request(portal(gymA, "trainer")), gymA);
    assertDenied(await member.request(portal(gymB, "member")), gymB);
    const attendanceReads = auth.attendanceState.reads - attendanceBefore;
    assert.equal(attendanceReads, 2, "Only the authorized Member portal reads attendance and the gym-local month total");
    const brandingReads = auth.counts.brandingReads - brandingBefore;
    assert.equal(brandingReads, 2, "Only the two authorized portals read branding once each");
    const inboxReads = auth.communicationInboxCalls.slice(inboxBefore);
    assert.deepEqual(inboxReads, [{ actorId: auth.tenantId("member"), gymId: gymA.id, role: "member" }],
      "Only the signed-in Member reads the inbox for their own active gym and role");
    const summaryReads = auth.dashboardSummaryReads.slice(summaryBefore).sort((a,b)=>a.kind.localeCompare(b.kind));
    assert.deepEqual(summaryReads,["announcement_board","attendance_month","member_workspace_balance","member_workspace_schedule"]
      .map(kind=>({kind,actorId:auth.tenantId("member"),gymId:gymA.id})));
    const briefReads=auth.trainerBriefReads.slice(briefBefore).sort((a,b)=>a.kind.localeCompare(b.kind));
    assert.deepEqual(briefReads,["class_board","staff_class_calendar","workout_templates"]
      .map(kind=>({kind,actorId:trainerId,gymId:gymA.id})));
    assert.equal(auth.counts.dataRequests - requestsBefore,
      auth.counts.membership - membershipsBefore + 6 + attendanceReads + brandingReads + inboxReads.length
      + summaryReads.filter(row=>row.kind !== "attendance_month").length + briefReads.length);
  });

  await scenario("assigns, reassigns, searches and ends primary trainer assignments without losing history", async () => {
    const admin = await signInTenant("trainer-assignment-admin");
    const a = await signInTenant("trainer-assignment-a");
    const b = await signInTenant("trainer-assignment-b");
    const aId = auth.tenantId("trainer-assignment-a");
    const bId = auth.tenantId("trainer-assignment-b");
    const memberPath = profile(gymA, activeMember);
    const trainerPath = portal(gymA, "trainer");
    const details = assignedMember(gymA, activeMember);
    const workspace = await admin.request(portal(gymA, "admin"));
    assert.ok(workspace.body.includes(`href="${trainers(gymA)}"`));
    const roster = await admin.request(trainers(gymA));
    assert.match(roster.body, /Avery Trainer/);
    assert.match(roster.body, /Revoked · 0 assigned members/);
    assert.doesNotMatch(roster.body, /Foreign Trainer/);
    const original = await admin.request(memberPath);
    assert.match(original.body, /Primary trainer/);
    assert.match(original.body, /No trainer assigned/);
    assert.match(original.body, /Membership history|Memberships are pending database activation/);
    assert.doesNotMatch(original.body, /Revoked Trainer|Foreign Trainer/);

    const pick = (page, id) => formData(page, { trainerId: id });
    const initial = await admin.request(memberPath, pick(original, aId));
    assert.match(initial.body, /Primary trainer saved/);
    assert.equal(auth.trainerAssignments.length, 1);
    const saved = { ...auth.trainerAssignments[0] };
    const stale = await admin.request(memberPath, pick(original, bId));
    assert.match(stale.body, /The assignment changed/);
    assert.deepEqual(auth.trainerAssignments, [saved]);
    const overview = await a.request(trainerPath);
    assert.match(overview.body, /Assigned members/);
    assert.match(overview.body.replaceAll("<!-- -->", ""), /1 active assignment/);
    assert.ok(overview.body.includes(`href="${details}"`));
    assert.match(overview.body, /aria-label="View details for Member 01"/);
    assert.match((await a.request(trainerPath + "?q=DIR-01")).body, /Member 01/);
    assert.match((await a.request(trainerPath + "?q=NoSuchMember")).body, /No matching assigned members/);
    assert.match((await a.request(details)).body, /Assigned to you/);
    assert.match((await b.request(details)).body, /Assigned member not found/);
    assert.doesNotMatch(overview.body, /Other gym fixture|Taylor Archive|Membership history|Edit full name/);
    assert.match((await admin.request(`${trainers(gymA)}/${aId}`)).body.replaceAll("<!-- -->", ""), /1 assigned member/);

    const newer = await admin.request(memberPath);
    assert.match(newer.body, /Avery Trainer/);
    assert.match((await admin.request(memberPath, pick(newer, bId))).body, /Primary trainer saved/);
    const [old, replacement] = auth.trainerAssignments;
    assert.deepEqual({ ...old, ended_at: null }, saved);
    assert.equal(old.ended_at, replacement.assigned_at);
    assert.equal(replacement.trainer_id, bId);
    assert.match((await a.request(details)).body, /Assigned member not found/);
    assert.match((await b.request(details)).body, /Assigned to you/);
    assert.match((await admin.request(`${trainers(gymA)}/${aId}?history=1`)).body, /Member 01/);

    const current = await admin.request(memberPath);
    const endForm = [...current.body.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(match => match[0]).find(form => form.includes("End assignment"));
    assert.ok(endForm);
    assert.match((await admin.request(memberPath, formData({ body: endForm }, { trainerId: "" }))).body, /Assignment ended/);
    assert.equal(auth.trainerAssignments.length, 2);
    assert.ok(auth.trainerAssignments.every(row => row.ended_at));
    assert.match((await b.request(trainerPath)).body, /No assigned members yet/);
    assert.match((await admin.request(`${trainers(gymA)}/${bId}?history=1`)).body, /Member 01/);
  });

  await scenario("shows trainer workload for the selected gym and local month without member details", async () => {
    const admin = await signInTenant("trainer-assignment-admin");
    const staff = await signInTenant("trainer-assignment-a");
    const trainer = auth.tenantId("trainer-assignment-a");
    const other = auth.tenantId("trainer-assignment-b");
    const path = trainers(gymA) + "/" + trainer;
    const day = calendarDateInZone("Asia/Karachi");
    const localStart = new Date(day + "T01:00:00+05:00");
    const workoutStart = auth.workouts.workout_assignments.length;
    const templateStart = auth.workouts.workout_templates.length;
    const classStart = auth.classes.sessions.length;
    const seedSession = (gym_id, trainer, title, at, cancelled = false) => ({
      id:randomUUID(), gym_id, trainer, title, instructor:"Fixture Coach", starts_at:at.toISOString(),
      ends_at:new Date(at.getTime()+45*60000).toISOString(), cancelled_at:cancelled ? at.toISOString() : null,
    });
    try {
      auth.trainerWorkloads.set(trainer, { gym: gymA.id, day, metrics: {
        scheduled: 2, completed: 1, cancelled: 1, scheduled_minutes: 90, completed_minutes: 45, capacity: 8, bookings: 2,
        held: 1, workouts_issued: 1, assignments_started: 1, assignments_at_close: 1,
      } });
      auth.classes.sessions.push(
        seedSession(gymA.id,trainer,"Local midnight circuit",localStart),
        seedSession(gymA.id,trainer,"Cancelled workload class",localStart,true),
        seedSession(gymA.id,other,"Other trainer workload class",localStart),
        seedSession(gymB.id,trainer,"Foreign workload class",localStart),
        seedSession(gymA.id,trainer,"Earlier month circuit",new Date("2025-03-01T01:00:00+05:00")),
      );
      for (const [gym_id, author_id, title] of [
        [gymA.id,trainer,"Verified template activity"], [gymA.id,other,"Other template activity"], [gymB.id,trainer,"Foreign template activity"],
      ]) {
        const template_id = randomUUID();
        auth.workouts.workout_templates.push({ id:template_id, gym_id, author_id });
        auth.workouts.workout_assignments.push({ id:randomUUID(), gym_id, template_id, member_id:foreignMember.id, title,
          assigned_at:localStart.toISOString(), ended_at:null, completed_at:null });
      }
      const view = await admin.request(path);
      assert.match(view.body.replaceAll("<!-- -->",""), /Today <span[^>]*>· 1/);
      assert.match(view.body, /Local midnight circuit/);
      assert.match(view.body, /Verified template activity/);
      assert.match(view.body, /Historical workload report/);
      assert.match(view.body, /Scheduled sessions/);
      assert.doesNotMatch(view.body, /Cancelled workload class|Other trainer workload class|Foreign workload class|Other template activity|Foreign template activity|Other gym fixture/);
      assert.match((await admin.request(path+"?month=2025-03")).body, /Earlier month circuit/);
      assert.doesNotMatch((await admin.request(path+"?month=2025-03")).body, /Local midnight circuit/);
      const otherView = await admin.request(trainers(gymA)+"/"+other);
      assert.match(otherView.body, /Other template activity/);
      assert.doesNotMatch(otherView.body, /Verified template activity|Foreign template activity/);
      assertDenied(await staff.request(path), gymA);
      assertDenied(await admin.request(trainers(gymB)+"/"+trainer), gymB);
      const revoked = await admin.request(trainers(gymA)+"/"+auth.tenantId("trainer-assignment-revoked"));
      assert.match(revoked.body, /Trainer access is revoked/);
      assert.match(revoked.body, /There are no recorded assignments from this trainer/);
      const reportPath = portal(gymA, "admin") + "/reports";
      const filters = "?view=trainer-workload&from=" + day + "&to=" + day;
      const compare = await admin.request(reportPath + filters);
      assert.match(compare.body, /Trainer comparison/);
      assert.match(compare.body, /Filter to trainer/);
      assert.match(compare.body, /No recorded activity in this period/);
      const scoped = filters + "&trainer=" + trainer;
      const single = await admin.request(reportPath + scoped);
      assert.match(single.body, /Booking utilization/);
      assert.match(single.body, /12\.5/);
      assert.doesNotMatch(single.body, /Foreign workload class|Other template activity|Other gym fixture/);
      const csv = await admin.request(reportPath + "/export" + scoped);
      assert.equal(csv.status, 200);
      assert.match(csv.headers.get("cache-control"), /private, no-store/);
      assert.match(csv.body, /"Current assigned members",0/);
      assert.match(csv.body, /"Completed session minutes",45/);
      assert.match(csv.body, /"Booking utilization \(%\)",12\.5/);
      assert.doesNotMatch(csv.body, /Other gym fixture|Foreign Trainer/);
      assert.equal((await staff.request(reportPath + "/export" + scoped)).status, 403);
      assert.equal((await admin.request(portal(gymB,"admin") + "/reports/export" + scoped)).status, 403);
      assert.equal((await admin.request(reportPath + "/export" + scoped + "&trainer=" + other)).status, 400);
      assert.equal((await admin.request(reportPath + "/export" + filters + "&trainer=" + auth.tenantId("trainer-assignment-foreign"))).status, 400);
    } finally {
      auth.trainerWorkloads.delete(trainer);
      auth.workouts.workout_assignments.splice(workoutStart);
      auth.workouts.workout_templates.splice(templateStart);
      auth.classes.sessions.splice(classStart);
    }
  });

  await scenario("protects trainer routes and assignment actions against forged scope and stale access", async () => {
    const admin = await signInTenant("trainer-assignment-admin");
    const memberPath = profile(gymA, activeMember);
    const form = await admin.request(memberPath);
    const staffId = auth.tenantId("trainer-assignment-a");
    const writes = auth.trainerState.writes;
    const tampered = formData(form, { trainerId: staffId });
    tampered.set("gym_id", gymB.id);
    assert.match((await admin.request(memberPath, tampered)).body, /This submission is invalid/);
    assert.match((await admin.request(memberPath, formData(form, { trainerId: "bad-id" }))).body, /Choose an active trainer/);
    assert.equal(auth.trainerState.writes, writes);
    for (const name of ["trainer-assignment-foreign", "trainer-assignment-revoked"]) {
      assert.match((await admin.request(memberPath, formData(form, { trainerId: auth.tenantId(name) }))).body, /Choose an active member and an active trainer in this gym/);
    }
    assertDenied(await admin.request(trainers(gymB)), gymB);
    assert.match((await admin.request(`${trainers(gymA)}/${auth.tenantId("trainer-assignment-foreign")}`)).body, /Trainer not found/);
    const settledWrites = auth.trainerState.writes;
    const trainer = await signInTenant("trainer-assignment-a");
    assertDenied(await trainer.request(trainers(gymA)), gymA);
    assertDenied(await trainer.request(assignedMember(gymB, foreignMember)), gymB);
    assert.match((await trainer.request(memberPath, formData(form, { trainerId: staffId }))).body, /Workspace access denied|Active Gym Admin access is required/);
    const customer = await signInTenant("member");
    assertDenied(await customer.request(assignedMember(gymA, activeMember)), gymA);
    const anon = browser(origin);
    assertRedirect(await anon.request(trainers(gymA)), "/login?status=session-required");
    const anonAuth = await signInTenant("anonymous-auth");
    assertRedirect(await anonAuth.request(trainers(gymA)), "/login?status=session-required");
    const suspended = await signInTenant("trainer-assignment-suspended");
    assertDenied(await suspended.request(portal(suspendedGym, "trainer")), suspendedGym);
    const revoked = await signInTenant("trainer-assignment-revocable");
    const cachedForm = await revoked.request(memberPath);
    auth.revoke("trainer-assignment-revocable");
    assert.match((await revoked.request(memberPath, formData(cachedForm, { trainerId: staffId }))).body, /Workspace access denied|Active Gym Admin access is required/);
    assert.equal(auth.trainerState.writes, settledWrites, "Denied requests never invoke the trainer write RPC");
    assert.equal(auth.trainerAssignments.filter(row => !row.ended_at).length, 0);

    try {
      auth.trainerState.ready = false;
      assert.match((await admin.request(trainers(gymA))).body, /Trainer assignments awaiting activation/);
      auth.trainerState.ready = true;
      auth.trainerState.failure = true;
      const failed = await trainer.request(portal(gymA, "trainer"));
      assert.match(failed.body, /Trainer information could not be loaded/);
      assert.doesNotMatch(failed.body, /private_trainer_provider_error/);
    } finally {
      auth.trainerState.ready = true;
      auth.trainerState.failure = false;
    }
  });

  await scenario("creates a workout prescription, schedules it, and logs training through the verified member session", async () => {
    const admin = await signInTenant("workout-admin");
    const trainer = await signInTenant("workout-trainer");
    const member = await signInTenant("workout-member");
    const other = await signInTenant("workout-other");
    const trainerBase = portal(gymA,"trainer") + "/workouts";
    const memberBase = portal(gymA,"member") + "/workouts";
    const adminBase = portal(gymA,"admin") + "/workouts";
    const forMember = trainerBase + `?view=assignments&member=${activeMember.id}`;
    assertRedirect(await browser(origin).request(memberBase), "/login?status=session-required");
    assertDenied(await member.request(trainerBase),gymA);
    assertDenied(await trainer.request(portal(gymB,"trainer") + "/workouts"),gymB);
    assert.match((await member.request(memberBase)).body,/No workouts on this page/);
    assert.match((await trainer.request(forMember)).body,/Member unavailable/);
    auth.workouts.pending = true;
    try {
      assert.match((await admin.request(adminBase)).body,/Workout setup pending/);
    } finally {
      auth.workouts.pending = false;
    }
    assert.match((await member.request(portal(gymA,"member"))).body,/Open workouts/);
    const library = await trainer.request(trainerBase);
    const exerciseFields = { name:"Box squat",muscle:"Quadriceps",equipment:"Bench",kind:"reps",
      instructions:"Sit back to the bench under control",image:"studio-floor",video:"https://youtu.be/AbCdEf123_-" };
    const writes = auth.workouts.calls;
    assert.match((await trainer.request(trainerBase,formData(library,{ ...exerciseFields,video:"https://youtube.com.example.test/watch?v=AbCdEf123_-" }))).body,/HTTPS YouTube/);
    const forged = formData(library,exerciseFields);
    forged.set("gym_id",gymB.id);
    assert.match((await trainer.request(trainerBase,forged)).body,/HTTPS YouTube/);
    assert.equal(auth.workouts.calls,writes,"bad media and injected fields never invoke the RPC");
    assert.match((await trainer.request(trainerBase,formData(library,exerciseFields))).body,/Saved to your gym/);
    const [exercise] = auth.workouts.exercises;
    assert.equal(exercise.video_id,"AbCdEf123_-");
    const templatePath = trainerBase + "?view=templates&edit=new";
    const builder = await trainer.request(templatePath);
    assert.match(builder.body,/Build a workout template/);
    const prescription = [{ exercise_id:exercise.id,sets:"1",target:"8",rest_seconds:"45",weight_kg:"17.50",notes:"Keep your knees aligned" }];
    assert.match((await trainer.request(templatePath,formData(builder,{name:"Lower Body",notes:"Warm up for five minutes",
      goal:"Build lower-body strength",weeks:"4",schedule:"Mondays and Thursdays",items:JSON.stringify(prescription)}))).body,/Saved to your gym/);
    const [template] = auth.workouts.workout_templates;
    assert.equal(template.revision,1);
    assert.equal(auth.workouts.workout_template_items[0].weight_kg,"17.50");
    const link = { id:randomUUID(),gym_id:gymA.id,member_id:activeMember.id,trainer_id:auth.tenantId("workout-trainer"),assigned_at:fixtureCreatedAt,ended_at:null };
    auth.trainerAssignments.push(link);
    assert.match((await trainer.request(assignedMember(gymA,activeMember))).body,/Member workouts/);
    const form = await trainer.request(forMember);
    const workoutDay=calendarDateInZone("America/New_York");
    const payload = formData(form,{template:template.id+":1",date:workoutDay,through:workoutDay});
    assert.match((await trainer.request(forMember,payload)).body,/Workout assigned/);
    assert.match((await trainer.request(forMember,payload)).body,/entry is already saved/);
    assert.equal(auth.workouts.workout_assignments.length,1);
    const [workout] = auth.workouts.workout_assignments;
    const detail = memberBase + "/" + workout.id;
    assert.match((await member.request(portal(gymA,"member"))).body,/Lower Body/);
    assert.match((await member.request(memberBase + `?member=${foreignMember.id}`)).body,/Lower Body/);
    assert.doesNotMatch((await other.request(detail)).body,/Lower Body|Box squat/);
    const session = await member.request(detail);
    assert.match(session.body,/Lower Body/);
    assert.match(session.body,/Box squat/);
    assert.match(session.body,/Warm up for five minutes/);
    assert.match(session.body,/Build lower-body strength/);
    assert.match(session.body,/Target end/);
    assert.match(session.body,/Keep your knees aligned/);
    assert.match(session.body,/youtube\.com\/watch\?v=AbCdEf123_-/);
    const record = formData(session,{ performed:"7",weight:"17.25" });
    await member.request(detail,record);
    const afterLog = await member.request(detail);
    assert.match(afterLog.body.replaceAll("<!-- -->",""),/1 of 1 sets logged/);
    assert.equal(auth.workouts.workout_set_logs[0].weight_kg,"17.25");
    assert.match((await trainer.request(trainerBase + "/" + workout.id)).body,/17\.25 kg/);
    const complete = formData(afterLog,{},"Complete workout");
    await member.request(detail,complete);
    assert.match((await member.request(detail)).body,/Completed/);
    assert.match((await admin.request(adminBase + "/" + workout.id)).body,/Completed/);
    const profilePath=profile(gymA,activeMember);
    const training=await admin.request(profilePath+"?section=workouts");
    assert.match(training.body,/Workout assignments/);
    assert.match(training.body,/Completed/);
    assert.match(training.body,/Fixture Coach/);
    assert.ok(training.body.includes(adminBase+"/"+workout.id));
    const activity=await admin.request(profilePath+"?section=activity");
    assert.match(activity.body,/Workout assigned/);
    assert.match(activity.body,/Workout completed/);
    assert.doesNotMatch(activity.body,/Warm up for five minutes/);
    assertDenied(await trainer.request(profilePath+"?section=activity"),gymA);
    assert.match((await admin.request(profile(gymA,foreignMember)+"?section=workouts")).body,/Member not found/);
    const second=auth.directoryRows.find(row=>row.gym_id===gymA.id&&row.status==="active"&&row.id!==activeMember.id);
    const secondLink={...link,id:randomUUID(),member_id:second.id};
    auth.trainerAssignments.push(secondLink);
    const groupPath=trainerBase+"?view=assignments";
    try {
      const group=await trainer.request(groupPath);
      const nextDay=new Date(Date.parse(workoutDay)+86_400_000).toISOString().slice(0,10);
      const groupData=formData(group,{template:template.id+":1",date:nextDay,through:nextDay},"Assign to selected members");
      groupData.append("members",activeMember.id);
      groupData.append("members",second.id);
      const forbidden= new FormData();
      for(const [key,value] of groupData) forbidden.append(key,value);
      forbidden.append("members",foreignMember.id);
      assert.match((await trainer.request(groupPath,forbidden)).body,/does not allow this action/);
      assert.equal(auth.workouts.workout_assignments.length,1);
      assert.match((await trainer.request(groupPath,groupData)).body,/Workout assigned/);
      assert.match((await trainer.request(groupPath,groupData)).body,/entry is already saved/);
      assert.equal(auth.workouts.workout_assignments.length,3);
    } finally {
      auth.workouts.workout_assignments.splice(1);
      auth.trainerAssignments.splice(auth.trainerAssignments.indexOf(secondLink),1);
    }
    link.ended_at = fixtureUpdatedAt;
    assert.match((await trainer.request(trainerBase + "/" + workout.id)).body,/Workout not available/);
    assert.match((await member.request(detail)).body,/Completed/);
    assert.equal(auth.workouts.workout_set_logs.length,1);
  });

  await scenario("publishes a local class, books and releases a seat, and preserves the cancelled roster", async () => {
    const admin=await signInTenant("class-admin");
    const trainer=await signInTenant("class-trainer");
    const member=await signInTenant("class-member");
    const adminPath=portal(gymA,"admin")+"/classes";
    const trainerPath=portal(gymA,"trainer")+"/classes";
    const memberPath=portal(gymA,"member")+"/classes";
    const newType=adminPath+"?type=new";
    assertRedirect(await browser(origin).request(memberPath),"/login?status=session-required");
    assertDenied(await trainer.request(adminPath),gymA);
    assertDenied(await member.request(portal(gymB,"member")+"/classes"),gymB);
    assert.match((await member.request(memberPath)).body,/No sessions on this page/);
    const getType=await admin.request(newType);
    const fields={title:"Mat Mobility",description:"A low-impact mobility session.",minutes:"45",capacity:"1",
      trainer:auth.tenantId("class-trainer"),active:"active"};
    const modified=formData(getType,fields);
    modified.set("gym_id",gymB.id);
    const writes=auth.classes.calls;
    assert.match((await admin.request(newType,modified)).body,/Enter a title/);
    assert.equal(auth.classes.calls,writes);
    assert.match((await admin.request(newType,formData(getType,fields))).body,/Schedule changes saved/);
    const [type]=auth.classes.types;
    const schedule=await admin.request(adminPath);
    const start=new Date(Date.now()+86_400_000).toISOString().slice(0,16);
    auth.classes.requiresOccurrence=true;
    const sessionInput={type:type.id+":1",start,weeks:"1",occurrence:""};
    assert.match((await admin.request(adminPath,formData(schedule,sessionInput))).body,/Choose the earlier or later occurrence/);
    assert.equal(auth.classes.sessions.length,0);
    assert.match((await admin.request(adminPath,formData(schedule,{...sessionInput,occurrence:"later"}))).body,/Schedule changes saved/);
    auth.classes.requiresOccurrence=false;
    const [session]=auth.classes.sessions;
    assert.equal(session.timezone,"Asia/Karachi");
    const browse=await member.request(memberPath);
    assert.match(browse.body,/Mat Mobility/);
    assert.match(browse.body,/1 place available/);
    await member.request(memberPath,formData(browse,{},"Book a place"));
    const booked=await member.request(memberPath+"?view=mine");
    assert.match(booked.body,/Your booking|Cancel my booking/);
    assert.equal(auth.classes.bookings.length,1);
    assert.match((await trainer.request(trainerPath+"/"+session.id)).body,/QA Class Member/);
    assert.doesNotMatch((await member.request(memberPath+"/"+session.id)).body,/QA Class Member/);
    await member.request(memberPath+"?view=mine",formData(booked,{},"Cancel my booking"));
    assert.match((await member.request(memberPath)).body,/1 place available/);
    assert.equal(auth.classes.bookings[0].cancelled,true);
    const again=await member.request(memberPath);
    await member.request(memberPath,formData(again,{},"Book a place"));
    const active=await admin.request(adminPath);
    await admin.request(adminPath,formData(active,{},"Confirm cancellation"));
    assert.match((await admin.request(adminPath+"?view=history")).body,/Mat Mobility/);
    const roster=await trainer.request(trainerPath+"/"+session.id);
    assert.match(roster.body,/Cancelled by member/);
    assert.match(roster.body,/Class cancelled/);
    assert.equal(auth.classes.bookings.length,2);
    const calendarQuery="?view=month&date="+session.starts_at.slice(0,10);
    const adminCalendar=await admin.request(adminPath+"/calendar"+calendarQuery);
    assert.match(adminCalendar.body,/Class calendar/);
    assert.match(adminCalendar.body,/Mat Mobility/);
    assert.match(adminCalendar.body,/Cancelled/);
    assert.match(adminCalendar.body,/All instructors/);
    assert.match((await trainer.request(trainerPath+"/calendar"+calendarQuery)).body,/Mat Mobility/);
    assert.doesNotMatch((await trainer.request(trainerPath+"/calendar"+calendarQuery)).body,/All instructors|QA Class Member/);
    assert.match((await admin.request(adminPath+"/calendar"+calendarQuery+"&trainer="+filterTrainer)).body,/Choose a valid date, view, and instructor/);
    assert.doesNotMatch((await member.request(memberPath+"/calendar"+calendarQuery)).body,/Mat Mobility/);
    assertDenied(await trainer.request(portal(gymB,"trainer")+"/classes/calendar"),gymB);
  });

  await scenario("reschedules a booked class without replacing the member reservation", async () => {
    const admin = await signInTenant("class-admin");
    const trainer = await signInTenant("class-trainer");
    const member = await signInTenant("class-member");
    const day = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10);
    const session = { id: randomUUID(), gym_id: gymA.id, type_id: randomUUID(), trainer: auth.tenantId("class-trainer"),
      title: "Booked mobility fixture", description: "Synthetic group class", instructor: "Fixture Coach", timezone: "Asia/Karachi",
      starts_at: day + "T05:00:00Z", ends_at: day + "T05:30:00Z", capacity: 6, revision: 1, cancelled_at: null,
      status: "Scheduled", instructor_available: true, local_start: day + "T10:00", editable: false, eligible: true };
    const original = { id: randomUUID(), session: session.id, actor: auth.tenantId("class-member"), cancelled: false };
    auth.classes.sessions.push(session);
    auth.classes.bookings.push(original);
    try {
      const path = portal(gymA, "admin") + "/classes?session=" + session.id;
      const selected = await admin.request(path);
      assert.match(selected.body, /Confirmed bookings stay in place/);
      const move = formData(selected, { start: day + "T11:00", occurrence: "" }, "Reschedule class");
      assertDenied(await trainer.request(path), gymA);
      assert.match((await admin.request(path,move)).body, /Confirmed bookings were kept/);
      assert.equal(session.revision, 2);
      assert.equal(session.local_start, day + "T11:00");
      assert.match((await admin.request(path,move)).body, /record changed/i);
      const memberView = await member.request(portal(gymA, "member") + "/classes?view=mine");
      assert.match(memberView.body, /Booked mobility fixture/);
      assert.match(memberView.body, /Your booking/);
      assert.equal(auth.classes.bookings.filter(row => row.session === session.id).length, 1);
      assert.equal(original.cancelled, false);
    } finally {
      auth.classes.sessions.splice(auth.classes.sessions.indexOf(session), 1);
      auth.classes.bookings.splice(auth.classes.bookings.indexOf(original), 1);
    }
  });

  await scenario("records exact offline payments, filters the ledger, and preserves a reversed receipt", async () => {
    const admin=await signInTenant("billing-admin");
    const member=await signInTenant("billing-member");
    const other=await signInTenant("workout-other");
    const trainer=await signInTenant("trainer");
    const adminPath=portal(gymA,"admin")+"/billing";
    const memberPath=portal(gymA,"member")+"/billing";
    assertRedirect(await browser(origin).request(memberPath),"/login?status=session-required");
    assertDenied(await member.request(adminPath),gymA);
    assertDenied(await admin.request(portal(gymB,"admin")+"/billing"),gymB);
    assert.doesNotMatch((await trainer.request(portal(gymA,"trainer")+"/billing")).body,/QA Monthly Term/);
    const beforeRecognition=await admin.request(adminPath);
    assert.match(beforeRecognition.body,/No membership balances/);
    assert.doesNotMatch((await member.request(memberPath)).body,/QA Monthly Term/);
    const unbilledPath=adminPath+"?view=unbilled";
    const review=await admin.request(unbilledPath);
    assert.match(review.body,/Saved term price/);
    const recognize=formData(review,{confirm:"yes"},"Confirm obligation");
    assert.doesNotMatch((await member.request(memberPath+"?view=unbilled")).body,/Confirm obligation|QA Monthly Term/);
    await admin.request(unbilledPath,recognize);
    assert.equal(auth.billing.recognized,true);
    assert.equal(auth.billing.entries.length,0);
    const original=await admin.request(adminPath);
    assert.match(original.body,/Outstanding/);
    const data={amount:"3.33",method:"cash",reference:"",memo:"QA private cash drawer memo"};
    const invalid=formData(original,{...data,amount:"3.333"});
    const writes=auth.billing.calls;
    assert.match((await admin.request(adminPath,invalid)).body,/correct currency precision/);
    assert.equal(auth.billing.calls,writes);
    const wrong=formData(original,data);
    wrong.set("member_id",foreignMember.id);
    assert.match((await admin.request(adminPath,wrong)).body,/Check the required fields/);
    assert.equal(auth.billing.calls,writes);
    const payment=formData(original,data);
    assert.match((await admin.request(adminPath,payment)).body,/Payment recorded/);
    assert.match((await admin.request(adminPath,payment)).body,/already recorded/);
    assert.equal(auth.billing.entries[0].amount_minor,"333");
    assert.equal(auth.billing.entries.length,1);
    assert.match((await member.request(memberPath)).body,/Partially paid/);
    assert.doesNotMatch((await other.request(memberPath)).body,/QA Monthly Term/);
    const partial=await admin.request(adminPath);
    assert.match((await admin.request(adminPath,formData(partial,{...data,amount:"6.67"}))).body,/exceeds the current outstanding balance/);
    assert.doesNotMatch((await admin.request(adminPath+"?view=ledger&from=2020-01-01&to=2020-01-02")).body,/SP-000001/);
    assert.match((await admin.request(adminPath+"?view=ledger&q=B-100")).body,/SP-000001/);
    const path="/"+auth.billing.entries[0].id;
    const memberReceipt=await member.request(memberPath+path);
    assert.match(memberReceipt.body,/SP-000001/);
    assert.match(memberReceipt.body,/Print or save as PDF/);
    assert.match(memberReceipt.body,/Gym staff/);
    assert.doesNotMatch(memberReceipt.body,/QA private cash drawer memo|Confirm reversal|Fixture Recorder/);
    assert.match((await other.request(memberPath+path)).body,/Receipt unavailable/);
    const receipt=await admin.request(adminPath+path);
    assert.match(receipt.body,/QA private cash drawer memo/);
    assert.match(receipt.body,/Fixture Recorder/);
    assert.match(receipt.body,/class="print:hidden"><dt[^>]*>Internal note/);
    await admin.request(adminPath+path,formData(receipt,{memo:"Offline QA correction"}));
    assert.equal(auth.billing.entries.length,2);
    assert.equal(auth.billing.entries[1].reversal_of,auth.billing.entries[0].id);
    assert.match((await member.request(memberPath+path)).body,/Open reversal receipt/);
    assert.match((await member.request(memberPath)).body,/Outstanding/);
    assert.equal(auth.billing.entries[0].amount_minor,"333");
  });

  await scenario("records a partial correction without replacing the paid receipt", async () => {
    const admin=await signInTenant("billing-admin");
    const member=await signInTenant("billing-member");
    const path=portal(gymA,"admin")+"/billing";
    const memberPath=portal(gymA,"member")+"/billing";
    const existing=auth.billing.entries.splice(0);
    const recognized=auth.billing.recognized;
    auth.billing.recognized=true;
    try {
      const balances=await admin.request(path);
      const payment={amount:"5.00",method:"external_card",reference:"EXT-QA-TEST",memo:""};
      assert.ok((await admin.request(path,formData(balances,payment))).body.includes("Payment recorded"));
      const original=auth.billing.entries[0];
      assert.equal(original.amount_minor,"500");
      const receiptPath=path+"/"+original.id;
      const saved=await admin.request(receiptPath);
      const reversal={memo:"Correction review",amount:"2.00",externalReference:"EXT-QA-REFUND"};
      assert.ok((await admin.request(receiptPath,formData(saved,reversal))).body.includes("Reversal recorded"));
      assert.equal(auth.billing.entries[1].amount_minor,"200");
      assert.equal(auth.billing.entries[1].reversal_of,original.id);
      const after=await admin.request(receiptPath);
      assert.ok(after.body.includes("Partially reversed") && after.body.includes("Total corrected"));
      const excess=await admin.request(receiptPath,formData(after,{...reversal,amount:"3.01"}));
      assert.ok(excess.body.includes("exceeds the amount remaining"));
      const memberReceipt=await member.request(memberPath+"/"+original.id);
      assert.ok(memberReceipt.body.includes("Partially reversed") && !memberReceipt.body.includes("Correction review"));
      assert.equal(auth.billing.entries.length,2);
      assert.equal(original.amount_minor,"500");
    } finally {
      auth.billing.entries.splice(0,auth.billing.entries.length,...existing);
      auth.billing.recognized=recognized;
    }
  });

  await scenario("gates online payment routes and keeps the simulator off by default", async () => {
    const admin = await signInTenant("billing-admin");
    const member = await signInTenant("billing-member");
    const trainer = await signInTenant("trainer");
    const memberPath = portal(gymA, "member") + "/billing/online";
    const adminPath = portal(gymA, "admin") + "/billing/online";
    assertRedirect(await browser(origin).request(memberPath), "/login?status=session-required");
    assertDenied(await member.request(adminPath), gymA);
    assertDenied(await admin.request(portal(gymB, "admin") + "/billing/online"), gymB);
    assert.doesNotMatch((await trainer.request(portal(gymA, "trainer") + "/billing/online")).body, /Checkout history/);
    const page = await member.request(memberPath + "?status=settled");
    assert.match(page.body, /No live provider connected/);
    assert.match(page.body, /No checkout activity/);
    assert.doesNotMatch(page.body, /Start checkout|Open verified receipt|Send test notification/);
    assert.match((await admin.request(adminPath)).body, /Checkout history/);
    const notification = await fetch(origin + "/api/payments/simulator", { method: "POST", body: "{}" });
    assert.equal(notification.status, 404);
  });

  await scenario("scopes the inbox and delivery workspace and saves recipient preferences", async () => {
    const member = await signInTenant("billing-member");
    const admin = await signInTenant("billing-admin");
    const trainer = await signInTenant("trainer");
    const memberPath = portal(gymA, "member") + "/notifications";
    const adminPath = portal(gymA, "admin") + "/notifications";
    assertRedirect(await browser(origin).request(memberPath), "/login?status=session-required");
    const inactiveStream = await member.request(memberPath + "/stream");
    assert.equal(inactiveStream.status, 404);
    assert.match(inactiveStream.headers.get("cache-control"), /private.*no-store/);
    assertDenied(await member.request(adminPath), gymA);
    assertDenied(await member.request(portal(gymB, "member") + "/notifications"), gymB);
    const inbox = await member.request(memberPath);
    assert.match(inbox.body, /Online payment verified/);
    assert.match(inbox.body, /1 unread/);
    const dashboard = await member.request(portal(gymA, "member"));
    assert.match(dashboard.body, /Recent notifications/);
    assert.match(dashboard.body, /Online payment verified/);
    assert.match(dashboard.body, /Open notification inbox/);
    const stored=auth.notifications.get(gymA.id+":"+auth.tenantId("billing-member"));
    const sample=stored.items[0];
    stored.items.push({...sample,id:randomUUID(),kind:"membership_renewed",category:"service"});
    const two=await member.request(memberPath);
    assert.match(two.body,/2 unread/);
    assert.match(two.body,/View membership/);
    assert.match((await member.request(memberPath,formData(two,{},"Mark as read"))).body,/Read status saved/);
    assert.equal(stored.items.filter(item=>item.read).length,1);
    const mark = formData(await member.request(memberPath), {}, "Mark all as read");
    assert.match((await member.request(memberPath, mark)).body, /Read status saved/);
    const caughtUp = await member.request(memberPath);
    assert.match(caughtUp.body, /caught up/);
    assert.doesNotMatch(caughtUp.body, /<button\b[^>]*>Mark (?:all )?as read<\/button>/);
    const retry = await member.request(memberPath, mark);
    assert.match(retry.body, /No notifications were updated/);
    assert.doesNotMatch(retry.body, /Read status saved/);
    const preferencesPath = memberPath + "?view=preferences";
    const preferences = await member.request(preferencesPath);
    assert.match(preferences.body, /Verification required/);
    await member.request(preferencesPath, formData(preferences, {}, "Enable Email service updates"));
    assert.match((await member.request(preferencesPath)).body, /Turn off Email service updates/);
    assert.doesNotMatch((await member.request(memberPath + "?view=delivery")).body, /Reminder schedule/);
    assert.match((await trainer.request(portal(gymA, "trainer") + "/notifications")).body, /No notifications on this page/);
    assert.match((await admin.request(adminPath + "?view=delivery")).body, /Reminder schedule/);
    assert.equal((await fetch(origin + "/api/communications/simulator", { method: "POST", body: "{}" })).status, 404);
  });

  await scenario("requires fresh MFA and the explicit capability for the platform user directory", async () => {
    const path = "/platform/users?"+new URLSearchParams({q:"Directory",status:"active",role:"member",gym:"fixture-gym"});
    const operator = await signInTenant("platform-directory");
    const auditor = await signInTenant("platform-auditor");
    assertRedirect(await browser(origin).request(path),"/login?status=session-required");
    assertRedirect(await operator.request(path),"/platform");
    assertRedirect(await auditor.request("/platform",formData(await auditor.request("/platform"),{code:"123456"})),"/platform");
    assert.match((await auditor.request(path)).body,/access denied\./);
    assert.doesNotMatch((await auditor.request("/platform")).body,/href="\/platform\/users"/);
    assertRedirect(await operator.request("/platform",formData(await operator.request("/platform"),{code:"123456"})),"/platform");
    assert.match((await operator.request("/platform")).body,/href="\/platform\/users"/);
    const result = await operator.request(path);
    assert.match(result.body,/Directory Fixture/);
    assert.match(result.body,/directory-fixture@example\.test/);
    assert.match(result.body,/Email verified/);
    assert.match(result.headers.get("cache-control"),/no-store/);
    assert.doesNotMatch(result.body,/raw_app_meta_data|encrypted_password|recovery_token/);
    assert.match((await operator.request(path+"&page=2")).body,/No accounts match/);
  });

  await scenario("publishes an announcement to eligible members and archives it without showing drafts", async () => {
    const admin = await signInTenant("announcement-admin");
    const reader = await signInTenant("announcement-reader");
    const outsider = await signInTenant("member");
    const path = portal(gymA,"admin")+"/announcements";
    const memberPath = portal(gymA,"member")+"/announcements";
    const today = calendarDateInZone("Asia/Karachi");
    const time = new Date(today+"T00:00:00Z");
    time.setUTCDate(time.getUTCDate()+2);
    const fields = { title:"Synthetic announcement",message:"Member notice body",starts:today,expires:time.toISOString().slice(0,10),
      audience:"all" };
    const page = await admin.request(path);
    assert.ok(page.body.includes("plan list is unavailable"), "The announcement form remains usable when the plan query fails");
    const form = formData(page,fields,"Save draft");
    await admin.request(path,form);
    const draft = await admin.request(path+"?status=draft");
    assert.match(draft.body,/Synthetic announcement/);
    assert.doesNotMatch((await reader.request(memberPath)).body,/Member notice body/);
    const publish = formData(draft,{confirm:"yes"},">Publish<");
    const denied = await outsider.request(path,publish);
    assert.match(denied.body,/Workspace access denied|Gym Admin access is required/);
    assert.match((await admin.request(path+"?status=draft")).body,/Synthetic announcement/);
    assert.doesNotMatch((await reader.request(memberPath)).body,/Member notice body/);
    await admin.request(path,publish);
    assert.match((await reader.request(memberPath)).body,/Member notice body/);
    assert.doesNotMatch((await outsider.request(memberPath)).body,/Member notice body/);
    const published = await admin.request(path+"?status=published");
    await admin.request(path,formData(published,{confirm:"yes"},">Archive<"));
    assert.doesNotMatch((await reader.request(memberPath)).body,/Member notice body/);
    assert.match((await admin.request(path+"?status=archived")).body,/Synthetic announcement/);
  });

  await scenario("enforces platform MFA and capabilities, onboards the first Admin, and gates tenant access on suspension", async () => {
    const visitor = browser(origin);
    const tenantAdmin = await signInTenant("platform-tenant-admin");
    const wrongAccount = await signInTenant("platform-other");
    const operator = await signInTenant("platform-operator");
    const auditor = await signInTenant("platform-auditor");
    assertRedirect(await visitor.request("/platform"), "/login?status=session-required");
    assert.match((await tenantAdmin.request("/platform")).body, /Platform workspace access denied/);
    assert.match((await wrongAccount.request("/platform")).body, /Platform workspace access denied/);
    assert.doesNotMatch((await tenantAdmin.request("/account")).body, />Platform workspace<\/a>/);
    assert.match((await operator.request("/account")).body, />Platform workspace<\/a>/);
    const step = await operator.request("/platform");
    assert.match(step.body, /Verify your identity/);
    assert.doesNotMatch(step.body, /Total gyms/);
    assert.match((await operator.request("/platform",formData(step,{code:"111111"}))).body, /code could not be verified/);
    assertRedirect(await operator.request("/platform",formData(step,{code:"123456"})), "/platform");
    const dashboard = await operator.request("/platform");
    assert.match(dashboard.body, /Total gyms/);
    assert.match(dashboard.body, /No gyms match these filters on this page/);
    assert.match(dashboard.body, /Tenant growth/);
    const provision = {
      displayName:"Synthetic Platform Studio",slug:"platform-fixture",timezone:"Asia/Karachi",
      currency:"PKR",email:tenantEmail("platform-invitee"),state:"active",
    };
    const requestForm = formData(dashboard,provision,"Prepare gym and invitation");
    const requestId = dashboard.body.match(/name="request" value="([^"]+)"/)?.[1]
      ?? dashboard.body.match(/value="([^"]+)" name="request"/)?.[1];
    assert.ok(requestId);
    requestForm.set("request",requestId);
    assert.match((await tenantAdmin.request("/platform",requestForm)).body, /requires current platform permission|Platform workspace access denied/);
    assert.equal(auth.platform.calls,0);
    assert.match((await operator.request("/platform",requestForm)).body, /Gym prepared/);
    assert.match((await operator.request("/platform",requestForm)).body, /already prepared/);
    assert.equal(auth.platform.gyms.length,1);
    const [gym] = auth.platform.gyms;
    const detailPath = "/platform/gyms/" + gym.id;
    assert.match((await operator.request("/platform")).body, new RegExp(detailPath));
    const detail = await operator.request(detailPath);
    assert.match(detail.body, /Synthetic Platform Studio/);
    assert.match(detail.body, /Tenant record/);
    assert.match(detail.body, /Recent platform activity/);
    const deniedDetail = await tenantAdmin.request(detailPath);
    assert.match(deniedDetail.body, /Platform gym access denied/);
    assert.doesNotMatch(deniedDetail.body, /Synthetic Platform Studio/);
    const invitation = gym.invitation;
    const invitePath = "/platform/join/" + invitation.id;
    assert.match((await operator.request("/platform?q=synthetic")).body, /Awaiting first Admin/);
    assert.match((await operator.request("/platform?q=foreign")).body, /No gyms match/);
    assertDenied(await operator.request(portal(gym,"admin")),gym);
    assert.match((await wrongAccount.request(invitePath,formData(await wrongAccount.request(invitePath),{displayName:"Wrong User"}))).body,
      /invitation is unavailable for your account/);
    const mailCode = await visitor.request(invitePath);
    assert.match(mailCode.body, /Verify email code/);
    assert.match((await visitor.request(invitePath,formData(mailCode,{email:provision.email,code:"000000"}))).body, /code could not be verified/);
    assertRedirect(await visitor.request(invitePath,formData(mailCode,{email:provision.email,code:"246810"})),invitePath);
    const acceptance = await visitor.request(invitePath);
    assertRedirect(await visitor.request(invitePath,formData(acceptance,{displayName:"Verified Invitee"})), "/account");
    assertRedirect(await visitor.request(invitePath,formData(acceptance,{displayName:"Replay"})), "/account");
    assert.match((await visitor.request("/account")).body, /Synthetic Platform Studio/);
    assertPortal(await visitor.request(portal(gym,"admin")),gym,"Gym Admin");
    assertDenied(await visitor.request(portal(gymA,"admin")),gymA);

    const active = await operator.request("/platform");
    assert.match((await operator.request("/platform",formData(active,{reason:"client_request"},"Suspend this gym"))).body, /Confirm the access change/);
    assert.match((await operator.request("/platform",formData(active,{reason:"client_request",confirm:"yes"},"Suspend this gym"))).body, /Gym access suspended/);
    assertDenied(await visitor.request(portal(gym,"admin")),gym);
    assertPortal(await tenantAdmin.request(portal(gymA,"admin")),gymA,"Gym Admin");
    const suspended = await operator.request("/platform");
    const scopedDirectory=await operator.request("/platform?status=suspended&sort=newest");
    assert.match(scopedDirectory.body,/Synthetic Platform Studio/);
    assert.match(scopedDirectory.body,/Operational alerts/);
    assert.match((await operator.request("/platform",formData(suspended,{reason:"access_restored",confirm:"yes"},"Restore this gym"))).body, /Gym access restored/);
    assertPortal(await visitor.request(portal(gym,"admin")),gym,"Gym Admin");
    assertRedirect(await auditor.request("/platform",formData(await auditor.request("/platform"),{code:"123456"})), "/platform");
    const auditView = await auditor.request("/platform");
    assert.match(auditView.body, /Platform activity/);
    assert.match(auditView.body, /Gym suspended/);
    assert.doesNotMatch(auditView.body, /Open provisioning form|Review suspension/);
    assert.match((await operator.request(detailPath)).body, /First Admin invitation/);
    const auditDetail = await auditor.request(detailPath);
    assert.match(auditDetail.body, /Recent platform activity/);
    assert.doesNotMatch(auditDetail.body, /First Admin invitation|platform-invitee/);
    auth.platform.revoked = true;
    assert.match((await operator.request("/platform")).body, /Platform workspace access denied/);
    assert.match((await operator.request(detailPath)).body, /Platform gym access denied/);
    const before = auth.platform.calls;
    await operator.request("/platform",requestForm);
    assert.equal(auth.platform.calls,before);
  });

  await scenario("enforces nutrition portal authorization and validates food writes", async () => {
    const admin = await signInTenant("billing-admin");
    const member = await signInTenant("billing-member");
    const trainer = await signInTenant("trainer");
    const library = portal(gymA, "admin") + "/nutrition";
    const diary = portal(gymA, "member") + "/nutrition";
    assertRedirect(await browser(origin).request(diary), "/login?status=session-required");
    assertDenied(await trainer.request(library), gymA);
    assertDenied(await admin.request(portal(gymB, "admin") + "/nutrition"), gymB);
    assert.match((await member.request(diary)).body, /has not linked a customer record/);
    assert.doesNotMatch((await member.request(diary + "?view=foods")).body, /Add a food/);
    const page = await admin.request(library);
    const fields = { name: "Synthetic oats", category: "grains", serving: "30", unit: "g", kcal: "100",
      protein: "5", carbs: "18.2", fat: "1.5", fiber: "", source: "Synthetic source" };
    assert.match(page.body, /No matching foods/);
    assert.match((await admin.request(library, formData(page, { ...fields, serving: "-1" }, "Save food"))).body, /Check the required fields/);
    assert.match((await admin.request(library, formData(page, fields, "Save food"))).body, /Saved\./);
    assert.doesNotMatch((await member.request(library, formData(page, fields, "Save food"))).body, /Saved\./);
  });

  await scenario("shows recorded retention evidence to the active Gym Admin and keeps other roles out", async () => {
    const admin = await signInTenant("billing-admin");
    const foreign = await signInTenant("other-admin");
    const trainer = await signInTenant("trainer");
    const signedOut = browser(origin);
    const path = portal(gymA,"admin")+"/retention";
    const other = portal(gymB,"admin")+"/retention";
    assertRedirect(await signedOut.request(path),"/login?status=session-required");
    assertDenied(await trainer.request(path),gymA);
    assertDenied(await admin.request(other),gymB);
    assert.equal(auth.retention.scopes.length,0);
    assert.match((await admin.request(path)).body,/Retention insights are awaiting database activation/);
    auth.retention.mode="ready";
    try {
      const viewed=await admin.request(path+"?q=Local&signal=attendance");
      assert.match(viewed.body,/Synthetic Local Retention Member/);
      assert.match(viewed.body,/1 visit in the recent period, down from 4/);
      assert.match(viewed.body,/Review member/);
      assert.doesNotMatch(viewed.body,/Synthetic Foreign Retention Member|churn score/i);
      assert.match((await foreign.request(other)).body,/Synthetic Foreign Retention Member/);
      assert.match((await admin.request(path+"?q=missing")).body,/No members match this view/);
      auth.retention.mode="limited";
      assert.match((await admin.request(path)).body,/Wait until the next minute/);
      auth.retention.mode="settings_required";
      assert.match((await admin.request(path)).body,/Gym timezone required/);
    } finally {
      auth.retention.mode="pending";
    }
  });

  await scenario("validates, saves and resets tenant branding and isolates authenticated workspaces", async () => {
    const path = settings(gymA) + "/branding";
    const foreignPath = settings(gymB) + "/branding";
    const admin = await signInTenant("billing-admin");
    const otherAdmin = await signInTenant("other-admin");
    const member = await signInTenant("billing-member");
    const otherMember = await signInTenant("branding-member-b");
    const trainer = await signInTenant("trainer");
    assertRedirect(await browser(origin).request(path), "/login?status=session-required");
    assertDenied(await admin.request(foreignPath), gymB);
    assertDenied(await member.request(path), gymA);
    const page = await admin.request(path);
    assert.match(page.body, /Gym branding/);
    assert.match(page.headers.get("cache-control"), /no-store/);
    const fields = { revision: "0", intent: "save", display_name: "Crimson Training Club", tagline: "Move with purpose",
      logo: "summit", primary_color: "#702a49", accent_color: "#75582E", contact_email: "club@example.test", contact_phone: "+442079460123" };
    assert.match((await admin.request(path, formData(page, {...fields, primary_color: "#ffffff"}, "Save branding"))).body, /Review the highlighted fields/);
    assert.match((await admin.request(path, formData(page, {...fields, tagline: "<script>invalid</script>"}, "Save branding"))).body, /Review the highlighted fields/);
    assert.equal(auth.branding.writes, 0);
    assert.match((await admin.request(path, formData(page, fields, "Save branding"))).body, /Gym branding saved/);
    assert.match((await admin.request(path, formData(page, fields, "Save branding"))).body, /Branding changed in another session/);
    const second = await otherAdmin.request(foreignPath);
    assert.match((await otherAdmin.request(foreignPath, formData(second, {...fields, display_name: "Verdant Studio", logo: "orbit",
      contact_email: "other@example.test", primary_color: "#234737"}, "Save branding"))).body, /Gym branding saved/);
    const a = await member.request(portal(gymA, "member"));
    const b = await otherMember.request(portal(gymB, "member"));
    assert.match(a.body, /Crimson Training Club/);
    assert.match(a.body, /club@example.test/);
    assert.doesNotMatch(a.body, /Verdant Studio|other@example.test/);
    assert.match(b.body, /Verdant Studio/);
    assert.doesNotMatch(b.body, /Crimson Training Club|club@example.test/);
    assertDenied(await otherMember.request(portal(gymA, "member")), gymA);
    assert.match((await trainer.request(portal(gymA,"trainer"))).body,/Crimson Training Club/);
    const saved = await admin.request(path);
    assert.match((await admin.request(path, formData(saved, {revision: "1", intent: "reset"}, "Save branding"))).body, /Studio Precision defaults restored/);
    assert.doesNotMatch((await member.request(portal(gymA,"member"))).body, /Crimson Training Club|club@example.test/);
    assert.equal(auth.branding.writes, 3);
  });

  await scenario("publishes one platform manifest and an uncacheable worker on the shared host", async () => {
    const manifest = await fetch(origin + "/manifest.webmanifest");
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers.get("content-type"), /manifest\+json/);
    const item = await manifest.json();
    assert.equal(item.id, "/studio-precision");
    assert.equal(item.scope, "/");
    assert.equal(item.start_url, "/account");
    assert.equal(item.display, "standalone");
    const foreign = await fetch(origin + "/manifest.webmanifest?gym=" + gymB.id, {headers: {"X-Forwarded-Host":"foreign.example.test"}});
    assert.deepEqual(await foreign.json(), item);
    for (const size of [192, 512]) {
      const response = await fetch(new URL(item.icons.find(icon => icon.sizes === `${size}x${size}`).src, origin));
      assert.match(response.headers.get("content-type"), /image\/png/);
      const image = Buffer.from(await response.arrayBuffer());
      assert.equal(image.readUInt32BE(16), size);
      assert.equal(image.readUInt32BE(20), size);
    }
    const worker = await fetch(origin + "/sw.js");
    assert.match(worker.headers.get("cache-control"), /no-store/);
    assert.match(await worker.text(), /fetch\(request, \{ cache: "no-store" \}\)/);
  });

  await scenario("protects CRM leads, validates writes and searches only the authorized gym", async () => {
    const admin = await signInTenant("billing-admin");
    const foreign = await signInTenant("other-admin");
    const trainer = await signInTenant("trainer");
    const path = portal(gymA,"admin")+"/leads";
    const otherPath = portal(gymB,"admin")+"/leads";
    const input = { name:"Synthetic enquiry <desk>", email:"Local@EXAMPLE.TEST", phone:"+12025550123", source:"website",
      interests:"Mobility", staff:"", note:"Synthetic contact note", code:"" };
    const adminBoard = await admin.request(path);
    assert.match(adminBoard.body,/No leads match this view/);
    assert.match((await admin.request(portal(gymA,"admin"))).body,/Leads &amp; referrals/);
    assertRedirect(await browser(origin).request(path),"/login?status=session-required");
    assertDenied(await trainer.request(path),gymA);
    assertDenied(await admin.request(otherPath),gymB);
    assert.match((await admin.request(path,formData(adminBoard,{...input,email:"wrong"},"Save lead"))).body,/Check the submitted fields/);
    const tampered=formData(adminBoard,input,"Save lead");
    tampered.set("gym_id",gymB.id);
    assert.match((await admin.request(path,tampered)).body,/Check the submitted fields/);
    assert.equal(auth.crm.writes,0);
    const created = await admin.request(path,formData(adminBoard,input,"Save lead"));
    const [lead] = auth.crm.leads;
    assert.ok(lead);
    assertRedirect(created,path+"/"+lead.id);
    const profile=await admin.request(path+"/"+lead.id);
    assert.match(profile.body,/Synthetic enquiry &lt;desk&gt;/);
    assert.match(profile.body,/local@example\.test/);
    assert.match(profile.body,/Synthetic contact note/);
    const secondBoard=await foreign.request(otherPath);
    await foreign.request(otherPath,formData(secondBoard,{...input,name:"Foreign CRM enquiry",email:"foreign@example.test"},"Save lead"));
    assert.equal(auth.crm.writes,2);
    const filtered=await admin.request(path+"?q=Synthetic&stage=new");
    assert.match(filtered.body,/Synthetic enquiry/);
    assert.doesNotMatch(filtered.body,/Foreign CRM enquiry|local@example\.test/);
    assert.doesNotMatch((await foreign.request(otherPath+"/"+lead.id)).body,/local@example\.test|Synthetic contact note/);
    assert.match((await admin.request(path+"?q=missing")).body,/No leads match this view/);
    auth.crm.failure="PGRST202";
    try { assert.match((await admin.request(path)).body,/Lead management is awaiting database activation/); }
    finally { auth.crm.failure=null; }
  });

  await scenario("protects the class waitlist forms and displays membership-scoped queue state", async () => {
    const member = await signInTenant("class-member");
    const trainer = await signInTenant("class-trainer");
    const session = randomUUID();
    const type = randomUUID();
    const today = calendarDateInZone("Asia/Karachi");
    const user = auth.tenantId("class-member");
    auth.classes.sessions.push({ id:session,gym_id:gymA.id,type_id:type,trainer:auth.tenantId("class-trainer"),
      title:"Synthetic full class",description:"Local waitlist fixture",instructor:"Test instructor",timezone:"Asia/Karachi",
      starts_at:today+"T12:00:00Z",ends_at:today+"T12:30:00Z",capacity:1,revision:1,cancelled_at:null,
      status:"Scheduled",instructor_available:true,local_start:today+"T17:00",editable:false,eligible:true });
    auth.classes.bookings.push({id:randomUUID(),session,actor:auth.tenantId("billing-member"),cancelled:false});
    auth.classes.waitlist={session,user,entry:null};
    try {
      const path = portal(gymA,"member")+"/classes";
      const initial = await member.request(path);
      assert.match(initial.body,/Synthetic full class/);
      assert.match(initial.body,/Join the waitlist/);
      const joined = await member.request(path,formData(initial,{},"Join the waitlist"));
      assert.match(joined.body.replaceAll("<!-- -->", ""),/Position 1/);
      assert.match(joined.body,/Leave the waitlist/);
      assert.match((await member.request(path+"?view=mine")).body,/Synthetic full class/);
      assert.doesNotMatch((await trainer.request(path,formData(joined,{},"Leave the waitlist"))).body,/You left the waitlist/);
      assert.equal(auth.classes.waitlist.entry.state,"waiting");
      const left = await member.request(path,formData(joined,{},"Leave the waitlist"));
      assert.match(left.body,/Left waitlist/);
      assertRedirect(await browser(origin).request(path),"/login?status=session-required");
      assertDenied(await member.request(portal(gymB,"member")+"/classes"),gymB);
    } finally {
      auth.classes.waitlist=null;
      auth.classes.sessions.splice(auth.classes.sessions.findIndex(row=>row.id===session),1);
      auth.classes.bookings.splice(auth.classes.bookings.findIndex(row=>row.session===session),1);
    }
  });

  await scenario("gates private exercise media and retains the authorized exercise library", async () => {
    const trainer = await signInTenant("workout-trainer");
    const member = await signInTenant("workout-member");
    const id = randomUUID();
    auth.workouts.exercises.push({ id, gym_id: gymA.id, name: "Media preview exercise", instructions: "Steady movement",
      muscle_group: "Core", equipment: "None", kind: "reps", image_ref: "studio-floor", video_id: "AbCdEf123_-" });
    try {
      const workspace = portal(gymA, "trainer") + "/workouts";
      const path = workspace + "/library/" + id;
      const library = await trainer.request(workspace + "?view=library");
      assert.match(library.body, /Manage media/);
      assert.match(library.body, /youtube\.com\/watch\?v=AbCdEf123_-/);
      const screen = await trainer.request(path);
      assert.match(screen.body, /Media preview exercise/);
      assert.match(screen.body, /awaiting private Storage and verifier/);
      assert.doesNotMatch(screen.body, /name="file"/);
      assertDenied(await member.request(path), gymA);
      assertDenied(await trainer.request(portal(gymB, "trainer") + "/workouts/library/" + id), gymB);
      assert.equal((await trainer.request(workspace + "/media/" + id)).status, 404);
    } finally {
      auth.workouts.exercises.splice(auth.workouts.exercises.findIndex(row => row.id === id), 1);
    }
  });

  await scenario("protects personal progress measurements and exports at the verified member route", async () => {
    const member = await signInTenant("billing-member");
    const trainer = await signInTenant("trainer");
    const admin = await signInTenant("billing-admin");
    const path = portal(gymA, "member") + "/progress";
    const review = portal(gymA, "trainer") + "/progress";
    const form = await member.request(path);
    const fields = { id: "", version: "0", day: calendarDateInZone("Asia/Karachi"), weight: "70", height: "",
      waist: "", hip: "", chest: "", arm: "", thigh: "", body_fat: "", weight_unit: "kg", length_unit: "cm", method: "", notes: "" };
    assert.match(form.body, /Record measurements/);
    assert.match((await member.request(path, formData(form, { ...fields, weight: "", body_fat: "25" }, "Save measurements"))).body, /Include the method/);
    assert.match((await member.request(path, formData(form, fields, "Save measurements"))).body, /Progress saved/);
    assertDenied(await trainer.request(path), gymA);
    assertDenied(await admin.request(path), gymA);
    assert.doesNotMatch((await trainer.request(review)).body, /Private notes \(optional\)|Save measurements/);
    assert.equal((await trainer.request(review + "/export")).status, 404);
    assertRedirect(await browser(origin).request(path), "/login?status=session-required");
    const file = await member.request(path + "/export");
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(JSON.parse(file.body).records, []);
  });

  await scenario("reports tenant activity, reconciles payments, and exports only authorized totals", async () => {
    const admin = await signInTenant("billing-admin");
    const trainer = await signInTenant("trainer");
    const member = await signInTenant("billing-member");
    const path = portal(gymA, "admin") + "/reports";
    const exportPath = path + "/export";
    const today = calendarDateInZone("Asia/Karachi");
    const before = auth.billing.entries.slice();
    const assignmentsReady=auth.assignmentState.ready;
    const previousSettings = auth.settingsRows.get(gymA.id);
    auth.settingsRows.set(gymA.id, {...previousSettings, gym_id: gymA.id, timezone: "Asia/Karachi", currency: "USD"});
    auth.assignmentState.ready=true;
    auth.billing.entries.splice(0, auth.billing.entries.length, {
      ...auth.billing.term, id: randomUUID(), obligation_id: auth.billing.term.id, receipt_number: "721",
      amount_minor: "250", method: "bank_transfer", reference: "Private reconciliation reference", reversal_of: null,
      recorded_on: today, recorded_at: new Date().toISOString(), timezone: "Asia/Karachi",
    });
    try {
      const start = auth.reports.calls;
      assertRedirect(await browser(origin).request(path), "/login?status=session-required");
      assertDenied(await trainer.request(path), gymA);
      assertDenied(await admin.request(portal(gymB, "admin") + "/reports"), gymB);
      assertRedirect(await browser(origin).request(exportPath), "/login?status=session-required");
      assert.equal((await member.request(exportPath)).status, 403);
      assert.equal((await admin.request(exportPath + "?from=2026-05-10&from=2026-05-11")).status, 400);
      assert.equal(auth.reports.calls, start);

      const report = await admin.request(path);
      assert.equal(report.status, 200);
      assert.match(report.body, /Attendance trend/);
      assert.match(report.body, /62\.5%/);
      assert.match(report.body, /Net recorded collections/);
      assert.match(report.body, /2\.50/);
      assert.match(report.body, /aria-current="page"[^>]*>Overview/);
      assert.match((await admin.request(path + "?from=2026-05-15&to=2026-05-10")).body, /Choose a period of up to 366 days/);

      const frequency=path+"?view=attendance&from="+today+"&to="+today;
      const firstFrequency=await admin.request(frequency);
      assert.match(firstFrequency.body,/Plan at time of visit/);
      assert.match(firstFrequency.body,/Studio frequency plan/);
      assert.ok(firstFrequency.body.includes(activeMember.member_number));
      assert.doesNotMatch(firstFrequency.body,/Other gym fixture/);
      const selectedFrequency=await admin.request(frequency+"&plan=9219ec74-9470-416b-8c8f-e6eafdc41323");
      assert.match(selectedFrequency.body,/value="9219ec74-9470-416b-8c8f-e6eafdc41323" selected/);
      assert.match((await admin.request(frequency+"&plan="+foreignMember.id)).body,/This plan is unavailable for the selected gym/);
      assertDenied(await member.request(frequency),gymA);

      const termDetail=portal(gymA,"admin")+"/memberships/"+auth.billing.term.id;
      const allocations=await admin.request(termDetail);
      const allocationMarkup=allocations.body.replaceAll("<!-- -->","");
      assert.match(allocationMarkup,/Payment allocations and adjustments/);
      assert.match(allocationMarkup,/Receipt SP-000721/);
      assert.match(allocationMarkup,/Stored orientation/);
      assert.match(allocationMarkup,/Private reconciliation reference/);
      assert.match((await admin.request(termDetail+"?allocationsPage=2")).body,/No more allocations on this page/);
      assertDenied(await trainer.request(termDetail),gymA);

      const ledger = await admin.request(path + "?view=ledger&q=B-100");
      assert.match(ledger.body, /QA Billing Member/);
      assert.match(ledger.body, /Private reconciliation reference/);
      assert.match((await admin.request(path + "?view=ledger&q=foreign-name")).body, /No payment entries match/);
      assert.match((await admin.request(path + "?view=ledger&from=2000-01-01")).body, /Choose a period of up to 366 days/);
      const bank=await admin.request(path+"?view=ledger&method=bank_transfer&status=recorded&sort=oldest");
      assert.match(bank.body,/Private reconciliation reference/);
      assert.match((await admin.request(path+"?view=ledger&method=cash")).body,/No payment entries match/);
      const reportPlan="9219ec74-9470-416b-8c8f-e6eafdc41323";
      const byPlan=await admin.request(path+"?plan="+reportPlan);
      assert.match(byPlan.body,/Studio frequency plan/);
      assert.doesNotMatch(byPlan.body.replace(/<script[\s\S]*?<\/script>/g,""),/Workout completions/);
      const byPlanCsv=await admin.request(exportPath+"?plan="+reportPlan);
      assert.equal(byPlanCsv.status,200);
      assert.match(byPlanCsv.body,/Studio frequency plan/);
      assert.doesNotMatch(byPlanCsv.body,/Workout trend/);
      const frequencyCsv=await admin.request(exportPath+"?view=attendance&from="+today+"&to="+today);
      assert.equal(frequencyCsv.status,200);
      assert.match(frequencyCsv.body,/Member number/);
      assert.ok(frequencyCsv.body.includes(activeMember.member_number));

      const csv = await admin.request(exportPath);
      assert.equal(csv.status, 200);
      assert.match(csv.headers.get("content-type"), /^text\/csv/);
      assert.match(csv.headers.get("content-disposition"), /attachment; filename=/);
      assert.match(csv.headers.get("cache-control"), /no-store/);
      assert.ok(csv.body.includes(`"'=HYPERLINK(""https://example.test"")"`));
      assert.doesNotMatch(csv.body, /Private reconciliation reference|QA Billing Member|B-100/);
      auth.reports.state = "pending";
      assert.match((await admin.request(path)).body, /Reporting is awaiting database activation/);
      auth.reports.state = "limited";
      const limited = await admin.request(exportPath);
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get("retry-after"), "60");
      assert.match((await admin.request(path)).body, /Report request limit reached/);
      auth.reports.state = "unconfigured";
      assert.match((await admin.request(path)).body, /Configure the gym timezone/);
    } finally {
      auth.reports.state = "ready";
      auth.assignmentState.ready=assignmentsReady;
      auth.billing.entries.splice(0, auth.billing.entries.length, ...before);
      if (previousSettings) auth.settingsRows.set(gymA.id, previousSettings);
      else auth.settingsRows.delete(gymA.id);
    }
  });

  await scenario("shows verified member snapshots and the closest renewal with scoped server pagination", async () => {
    const member = await signInTenant("dashboard-member");
    const first = await member.request(portal(gymA, "member") + "?memberId=" + foreignMember.id);
    assertPortal(first, gymA, "Member", "Welcome back, Samira");
    assert.match(first.body, /data-membership-status="Active"/);
    assert.match(first.body, /My current snapshot/);
    assert.match(first.body, /PKR 2,000\.00/);
    assert.match(first.body, /PKR 2,500\.00/);
    assert.match(first.body, /Upcoming renewal<\/strong><br\/>My next renewal/);
    assert.match(first.body, /Days remaining/);
    assert.match(first.body, /membershipPage=2#membership-history/);
    assert.match(first.body, /America\/New_York/);
    assert.match(first.body,/Coach Avery/);
    assert.match(first.body,/Mobility appointment/);
    assert.match(first.body,/0<\/strong>.*visits.*this gym-local month/);
    assert.match(first.body,/USD 8\.00/);
    assert.match(first.body,/Coaching desk update/);
    assert.match(first.body,/1 unread notification/);
    assert.doesNotMatch(first.body, /Birch future snapshot|Past plan 1<|Preview data|Studio visits|Metadata name|Mark as paid/);
    const second = await member.request(portal(gymA, "member") + "?membershipPage=2");
    assert.match(second.body, /My current snapshot/);
    assert.match(second.body.replaceAll("<!-- -->", ""), /Page 2/);
    assert.match(second.body, /Past plan 1</);
    assert.match(second.body, /Newer terms/);
    const anotherGym = await member.request(portal(gymB, "member"));
    assert.match(anotherGym.body, /data-membership-status="Upcoming"/);
    assert.match(anotherGym.body, /Birch future snapshot/);
    assert.doesNotMatch(anotherGym.body, /My current snapshot|Past plan/);
    assert.match(anotherGym.body,/No trainer assigned/);
    assert.match(anotherGym.body,/No upcoming bookings/);
    assert.doesNotMatch(anotherGym.body,/Coach Avery|Mobility appointment|Coaching desk update/);
    const detailPath=portal(gymA,"member")+"/membership";
    assert.match(first.body,/Open membership details/);
    const details=await member.request(detailPath+"?memberId="+foreignMember.id);
    assert.match(details.body,/My membership/);
    assert.match(details.body,/My current snapshot/);
    assert.match(details.body,/Previously purchased locker access/);
    assert.match(details.body,/Two coaching orientations/);
    assert.match((await member.request(detailPath+"?membershipPage=2")).body,/No benefits snapshot is available for this term/);
    assert.match(details.body,/Contact your gym to arrange a renewal/);
    assert.ok(details.body.includes(detailPath+"?membershipPage=2#membership-history"));
    assert.doesNotMatch(details.body,/Birch future snapshot|Mark as paid/);
    const admin=await signInTenant("directory-admin");
    assertDenied(await admin.request(detailPath),gymA);
    assertRedirect(await browser(origin).request(detailPath),"/login?status=session-required");
    assert.ok(auth.dashboardRequests.some((entry) => entry.gymId === gymA.id && entry.limit === "13" && entry.offset === "12"));
    assert.ok(auth.dashboardRequests.every((entry) => entry.memberId !== foreignMember.id));
  });

  await scenario("handles expired, unlinked, empty, missing timezone and unavailable Member data", async () => {
    for (const [account, pattern] of [
      ["dashboard-expired", /data-membership-status="Expired"/], ["dashboard-unlinked", /No linked member record/],
      ["dashboard-empty", /No membership assigned/], ["dashboard-no-timezone", /once your gym sets its timezone/],
      ["dashboard-pending", /Membership access pending/], ["dashboard-error", /Membership could not be loaded/],
    ]) {
      const user = await signInTenant(account);
      const requestsBefore = auth.dashboardRequests.length;
      const page = await user.request(portal(gymA, "member"));
      assert.match(page.body, pattern);
      assert.doesNotMatch(page.body, /private history provider detail|Preview data/);
      if (account === "dashboard-unlinked") assert.equal(auth.dashboardRequests.length - requestsBefore, 1);
      if (account === "dashboard-empty") assertPortal(page, gymA, "Member", "Welcome back");
      if (account === "dashboard-no-timezone") assert.match(page.body, /Dated history/);
      if (account === "dashboard-error") assert.match(page.body, /Reload membership/);
    }
  });

  await scenario("blocks revoked, suspended, wrong-role, signed-out and anonymous Auth before Member data reads", async () => {
    const requestsBefore = auth.dashboardRequests.length;
    const attendanceBefore = auth.attendanceState.reads;
    for (const [account, gym] of [["dashboard-revoked", gymA], ["dashboard-suspended", suspendedGym],
      ["other-admin", gymB], ["trainer", gymA], ["member", gymB]]) {
      const user = await signInTenant(account);
      assertDenied(await user.request(portal(gym, "member")), gym);
    }
    const member = await signInTenant("dashboard-member");
    assertDenied(await member.request(portal(gymA, "admin")), gymA);
    const anonymous = await signInTenant("dashboard-anonymous");
    assertRedirect(await anonymous.request(portal(gymA, "member")), "/login?status=session-required");
    assertRedirect(await browser(origin).request(portal(gymA, "member")), "/login?status=session-required");
    assert.equal(auth.dashboardRequests.length, requestsBefore);
    assert.equal(auth.attendanceState.reads, attendanceBefore);
  });

  await scenario("serves development role previews with synthetic data and zero Supabase requests", async () => {
    const guest = browser(origin);
    const before = { auth: auth.counts.authRequests, data: auth.counts.dataRequests };
    for (const [role, heading, scenario] of [
      ["trainer", "Good to see you, Avery", "Strength fundamentals"],
      ["member", "Welcome back, Maya", "Studio Access"],
      ["super-admin", "Platform overview", "Meridian Fieldhouse"],
    ]) {
      const page = await guest.request("/preview/" + role);
      assert.equal(page.status, 200);
      assert.ok(page.body.includes('id="role-heading">' + heading + "</h1>"));
      assert.ok(page.body.includes("Synthetic examples for UI review"));
      assert.ok(page.body.includes(scenario));
      assert.ok(!page.body.includes(gymA.name) && !page.body.includes(gymB.name));
    }
    const platformPath = await guest.request("/super-admin");
    assert.equal(platformPath.status, 404);
    const invalidPreview = await guest.request("/preview/gym-admin");
    assert.doesNotMatch(invalidPreview.body, /Synthetic examples for UI review/);
    assert.match(invalidPreview.body, /404|NEXT_HTTP_ERROR_FALLBACK/);
    assert.equal(auth.counts.authRequests, before.auth);
    assert.equal(auth.counts.dataRequests, before.data);
    for (const role of ["trainer", "member"]) {
      assertRedirect(await guest.request(portal(gymA, role)), "/login?status=session-required");
    }
  });

  await scenario("requires an explicit gym choice and checks each gym's role", async () => {
    const multiple = await signInTenant("multiple");
    const chooser = await multiple.request("/account");
    assert.equal(chooser.headers.get("location"), null);
    assert.ok(chooser.body.includes("Choose a workspace"));
    assert.ok(chooser.body.includes('href="' + portal(gymA, "admin") + '"'));
    assert.ok(chooser.body.includes('href="' + portal(gymB, "trainer") + '"'));
    assertPortal(await multiple.request(portal(gymA, "admin")), gymA, "Gym Admin");
    assertPortal(await multiple.request(portal(gymB, "trainer")), gymB, "Trainer", "Welcome back");
    assertDenied(await multiple.request(portal(gymB, "admin")), gymB);
  });

  await scenario("denies revoked, suspended, and unassigned users safely", async () => {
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

  await scenario("keeps the account usable and portals closed with missing permissions or tables", async () => {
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

  await scenario("loads the real directory route with accessible controls and bounded server pagination", async () => {
    const admin = await signInTenant("directory-admin");
    const portalPage = await admin.request(portal(gymA, "admin"));
    assertPortal(portalPage, gymA, "Gym Admin");
    assert.ok(portalPage.body.includes('href="' + directory(gymA) + '"'));
    const first = await admin.request(directory(gymA));
    assert.equal(first.status, 200);
    assert.match(first.body, /href="#portal-main"[^>]*>Skip to content<\/a>/);
    assert.match(first.body, /<main id="portal-main" tabindex="-1"/i);
    assert.ok(first.body.includes("Members directory"));
    assert.ok(first.body.includes('for="member-search"') && first.body.includes('for="member-status"'));
    assert.ok(first.body.includes('role="region"') && first.body.includes('aria-label="Members table"'));
    assert.ok(first.body.includes('href="' + directory(gymA) + '/new"'));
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

  await scenario("searches two fields literally, filters statuses, and keeps filters across pages", async () => {
    const admin = await signInTenant("directory-admin");
    const path = directory(gymA);
    const byNumber = await admin.request(path + "?q=dir-23");
    assert.equal(auth.directoryRequests.at(-1)?.or, '(full_name.imatch."dir-23",member_number.imatch."dir-23")');
    assert.ok(byNumber.body.includes("Member 23") && !byNumber.body.includes("Member 22"),
      "Member-number search should show only its matching row. Empty: " + byNumber.body.includes("No matching members")
      + "; error: " + byNumber.body.includes("Members could not be loaded"));
    const punctuation = await admin.request(path + "?" + new URLSearchParams({ q: '"quoted, (qa)* \\' }));
    assert.ok(punctuation.body.includes("DIR-QUOTE") && !punctuation.body.includes("DIR-23"));
    const row = auth.directoryRows.find(({ member_number }) => member_number === "DIR-QUOTE");
    const originalName = row.full_name;
    try {
      row.full_name = "QA <em>Member label</em>";
      const rendered = await admin.request(path + "?q=dir-quote");
      assert.ok(rendered.body.includes("QA &lt;em&gt;Member label&lt;/em&gt;"));
      assert.ok(!rendered.body.includes("<em>Member label</em>"));
      const reflected = await admin.request(path + "?" + new URLSearchParams({ q: "<em>Member label</em>" }));
      assert.ok(reflected.body.includes('value="&lt;em&gt;Member label&lt;/em&gt;"'));
      assert.ok(!reflected.body.includes("<em>Member label</em>"));
    } finally {
      row.full_name = originalName;
    }
    const nonMatch = await admin.request(path + "?" + new URLSearchParams({ q: 'x"),status.eq.active,(' }));
    assert.ok(nonMatch.body.includes("No matching members"));
    const filtered = await admin.request(path + "?q=Member&status=active");
    assert.ok(decodeAttribute(filtered.body).includes('href="' + path + '?q=Member&status=active&page=2"'));
    const sorted = await admin.request(path + "?q=Member&status=active&sort=name-desc");
    assert.ok(decodeAttribute(sorted.body).includes('href="' + path + '?q=Member&status=active&sort=name-desc&page=2"'));
    assert.match(sorted.body, /Member 23/);
    const archived = await admin.request(path + "?status=archived");
    assert.ok(archived.body.includes("Taylor Archive") && !archived.body.includes("Member 23"));
    const empty = await signInTenant("directory-empty");
    assert.ok((await empty.request(directory(emptyGym))).body.includes("No members yet"));
  });

  await scenario("combines directory filters on the server and preserves them from list to member profile", async () => {
    const admin=await signInTenant("directory-advanced");
    const path=directory(gymA);
    const query=new URLSearchParams({
      q:"Member",status:"active",sort:"number",plan:filterPlan,trainer:filterTrainer,membership:"current",
      joinedFrom:"2026-11-14",joinedTo:"2026-11-14",
    });
    const filtered=await admin.request(path+"?"+query);
    assert.match(filtered.body,/Fixture strength plan/);
    assert.match(filtered.body,/Fixture Coach/);
    assert.match(filtered.body,/DIR-01/);
    assert.doesNotMatch(filtered.body,/DIR-02|Other gym fixture/);
    const detail=await admin.request(profile(gymA,activeMember)+"?"+query);
    assert.ok(decodeAttribute(detail.body).includes('href="'+path+'?'+query+'"'),"Profile retains all directory filters");
    const invalidPlan=new URLSearchParams(query);invalidPlan.set("plan",foreignMember.id);
    assert.match((await admin.request(path+"?"+invalidPlan)).body,/Choose an available plan or trainer/);
    assert.match((await admin.request(path+"?joinedFrom=2026-11-15&joinedTo=2026-11-14")).body,/start date on or before the end date/);
  });

  await scenario("fails closed for missing grants, an upstream error, and unauthorized directory requests", async () => {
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

  await scenario("validates required fields and length before sending a write", async () => {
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

  await scenario("completes dedicated member intake with preserved filters and authorized next steps", async () => {
    const admin = await signInTenant("directory-admin");
    const trainer = await signInTenant("trainer-assignment-a");
    const path = directory(gymA) + "/new?q=Taylor&status=archived&page=2";
    const name = "Batch Nine Walk In";
    const number = "QA-B9-INTAKE";
    const before = auth.counts.memberInserts;
    const original = await admin.request(path);
    assert.match(original.body, /Name and member number are required/);
    assertDenied(await trainer.request(path), gymA);
    assertDenied(await admin.request(directory(gymB)+"/new"), gymB);
    assertRedirect(await browser(origin).request(path), "/login?status=session-required");
    const invalid = await admin.request(path, formData(original, { fullName:" ", memberNumber:number }));
    assert.match(invalid.body, /aria-invalid="true"/);
    assert.match(invalid.body, /value="QA-B9-INTAKE"/);
    assert.equal(auth.counts.memberInserts, before);
    const fields = { fullName:"  Batch Nine Walk In  ", memberNumber:number };
    const saved = await admin.request(path, formData(original, fields));
    assert.match(saved.body, /Member added/);
    assert.match(saved.body, /Open member profile/);
    assert.match(saved.body, /Assign membership/);
    assert.match(saved.body, /Create another member/);
    const records = auth.directoryRows.filter(row=>row.gym_id===gymA.id&&row.member_number===number);
    assert.equal(records.length, 1);
    const [record] = records;
    assert.equal(record.full_name, name);
    assert.equal(record.user_id ?? null, null);
    assert.equal(record.status, "active");
    const hasNextSteps = decodeAttribute(saved.body);
    assert.ok(hasNextSteps.includes(profile(gymA, record)+"?q=Taylor&status=archived&page=2"));
    assert.ok(hasNextSteps.includes("membership=manage#membership-editor"));
    assert.ok(hasNextSteps.includes(directory(gymA)+"?q=Taylor&status=archived&page=2"));
    assert.match((await admin.request(path, formData(original, fields))).body, /This member number already exists in this gym/);
    assert.equal(auth.directoryRows.filter(row=>row.gym_id===gymA.id&&row.member_number===number).length, 1);
    auth.directoryRows.splice(auth.directoryRows.indexOf(record),1);
  });

  await scenario("saves gym-scoped operational contact details and resolves a phone lookup", async () => {
    const admin = await signInTenant("directory-advanced");
    const trainer = await signInTenant("trainer-assignment-a");
    const intake = directory(gymA) + "/new";
    const form = await admin.request(intake);
    const fields = { fullName: "Synthetic Contact Member", memberNumber: "QA-CONTACT-26",
      contactEmail: " QA.Contact@Example.test ", contactPhone: " +44 (20) 7946-0876 " };
    const invalid = await admin.request(intake, formData(form, { ...fields, contactPhone: "12" }));
    assert.match(invalid.body, /Enter 7 to 15 digits/);
    assert.match(invalid.body, /QA-CONTACT-26/);
    assert.equal(auth.directoryRows.some(row => row.member_number === fields.memberNumber), false);
    const saved = await admin.request(intake, formData(form, fields));
    assert.match(saved.body, /Member added/);
    const record = auth.directoryRows.find(row => row.member_number === fields.memberNumber);
    assert.ok(record);
    const previousSettings = auth.settingsRows.get(gymA.id);
    const attendanceReady = auth.attendanceState.ready;
    try {
      assert.equal(record.gym_id, gymA.id);
      assert.equal(record.user_id ?? null, null);
      assert.equal(record.contact_email, "qa.contact@example.test");
      assert.equal(record.contact_phone, "+442079460876");
      const directoryPath = directory(gymA)+"?contact=provided";
      const directoryPage = await admin.request(directoryPath);
      const search = await admin.request(directoryPath,formData(directoryPage,{contactSearch:"(20) 7946-0876"}));
      assert.ok(search.body.includes("1 matches on this page") && search.body.includes("Synthetic Contact Member"),
        "Private directory lookup must render an authorized result");
      const legacy = await admin.request(directoryPath+"&q="+encodeURIComponent("qa.contact@example.test"));
      assertRedirect(legacy,directoryPath);
      assert.doesNotMatch(legacy.headers.get("location")??"",/qa\.contact|%40/);
      const postedToWrongField = await admin.request(directoryPath,formData(directoryPage,{q:"qa.contact@example.test"},"Apply filters"));
      assertRedirect(postedToWrongField,directory(gymA));
      const path = profile(gymA, record);
      const details = await admin.request(path);
      assert.match(details.body, /Operational contact/);
      const updated = await admin.request(path, formData(details, { contactEmail:"",contactPhone:"+44 20 7946 0876" }, "Save contact"));
      assert.match(updated.body, /Contact details saved/);
      assert.equal(record.contact_email, null);
      const stale = await admin.request(path, formData(details, { contactEmail:"new@example.test",contactPhone:"" }, "Save contact"));
      assert.match(stale.body, /This member changed while you were editing/);
      assert.equal(record.contact_email, null);
      assertDenied(await trainer.request(path), gymA);
      auth.settingsRows.set(gymA.id, { ...previousSettings, timezone:"UTC" });
      auth.attendanceState.ready = true;
      const attendance = portal(gymA,"admin")+"/attendance";
      const attendancePage = await admin.request(attendance);
      const matches = await admin.request(attendance,formData(attendancePage,{contactSearch:"7946-0876"}));
      assert.ok(matches.body.includes("1 matches on this page") && matches.body.includes("Synthetic Contact Member"),
        "Private phone lookup must render an authorized result");
      assert.ok(!/7946-0876|79460876/.test(matches.body),"Submitted phone fragment must not be echoed");
      assert.ok(decodeAttribute(matches.body).includes(attendance+"?member="+record.id+"#check-in"));
      assert.match((await admin.request(attendance+"?member="+record.id)).body,/Mark present for Synthetic Contact Member/);
      assertRedirect(await admin.request(attendance+"?lookup=7946-0876"),attendance);
    } finally {
      if (previousSettings) auth.settingsRows.set(gymA.id, previousSettings);
      else auth.settingsRows.delete(gymA.id);
      auth.attendanceState.ready = attendanceReady;
      auth.directoryRows.splice(auth.directoryRows.indexOf(record), 1);
    }
  });

  await scenario("creates a normalized walk-in, refreshes the directory, and rejects duplicates without changing existing rows", async () => {
    const admin = await signInTenant("directory-admin");
    const path = directory(gymA);
    const filters = "?q=existing&status=archived&page=2";
    const filtered = await admin.request(path + filters);
    assert.ok(decodeAttribute(filtered.body).includes('href="' + path + '/new' + filters + '"'));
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

  await scenario("does not write on tampered, signed-out, wrong-role, cross-gym, revoked, or suspended submissions", async () => {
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

  await scenario("reports pending write permissions without claiming that the member was added", async () => {
    const admin = await signInTenant("directory-write-pending");
    const path = directory(gymA) + "?add=1";
    const page = await admin.request(path);
    const before = auth.directoryRows.length;
    const blocked = await admin.request(path, formData(page, { fullName: "Pending fixture", memberNumber: "PENDING-1" }));
    assert.ok(/<p[^>]+data-form-error[^>]*>[^<]*Write permissions may still be pending/.test(blocked.body), "The pending message must be shown in the form");
    assert.doesNotMatch(blocked.body, /Member added|private fixture write-grant detail/);
    assert.equal(auth.directoryRows.length, before);
  });

  await scenario("opens member profiles by UUID and keeps archived profiles read-only", async () => {
    const admin = await signInTenant("directory-admin");
    const filters = "?q=DIR-01&status=active";
    const link = profile(gymA, activeMember) + filters;
    const list = await admin.request(directory(gymA) + filters);
    assert.ok(decodeAttribute(list.body).includes('href="' + link + '">Member 01'));
    const detail = await admin.request(link);
    assert.match(detail.body, /<h1[^>]*>Member 01<\/h1>/);
    assert.ok(decodeAttribute(detail.body).includes('href="' + directory(gymA) + filters + '"'));
    assert.match(detail.body, /Back to Members/);
    assert.match(detail.body, /DIR-01/);
    assert.ok(detail.body.includes('dateTime="' + fixtureCreatedAt + '"'));
    assert.ok(detail.body.includes('dateTime="' + fixtureUpdatedAt + '"'));
    assert.ok(decodeAttribute(detail.body).includes('href="' + link + '&edit=1#edit-member"'));

    const archive = await admin.request(profile(gymA, archivedMember) + "?edit=1");
    assert.match(archive.body, /<h1[^>]*>Taylor Archive<\/h1>/);
    assert.match(archive.body, /Archived members are read-only/);
    assert.doesNotMatch(archive.body, /name="fullName"/);
    const foreign = await admin.request(profile(gymA, foreignMember) + "?edit=1");
    assert.match(foreign.body, /Member not found/);
    assert.doesNotMatch(foreign.body, /Other gym fixture|name="fullName"/);
    assert.match((await admin.request(profile(gymA, { id: randomUUID() }))).body, /Member not found/);
    const before = auth.counts.memberProfiles;
    assert.match((await admin.request(profile(gymA, { id: "not-a-uuid" }))).body, /Member not found/);
    assert.equal(auth.counts.memberProfiles, before);
  });

  await scenario("validates profile names, rejects protected fields, and refreshes after the exact update", async () => {
    const admin = await signInTenant("directory-admin");
    const path = profile(gymA, activeMember);
    const edit = path + "?edit=1";
    const form = await admin.request(edit);
    assert.match(form.body, /for="member-full-name">Full name/);
    assert.match(form.body, /id="member-full-name"[^>]*value="Member 01"/);
    const snapshot = structuredClone(auth.directoryRows);
    const before = auth.counts.memberUpdates;
    const invalid = await admin.request(edit, formData(form, { fullName: "   " }));
    assert.ok(/aria-describedby="member-full-name-error" aria-invalid="true"/.test(invalid.body));
    assert.match(invalid.body, /Enter the full name\./);
    const long = await admin.request(edit, formData(form, { fullName: "x".repeat(201) }));
    assert.match(long.body, /Use 200 characters or fewer\./);
    const forged = formData(form, { fullName: "Forged change" });
    for (const [key, value] of Object.entries({ id: foreignMember.id, gym_id: gymB.id, member_number: "ALTERED", user_id: userId, status: "archived" })) {
      forged.append(key, value);
    }
    const rejected = await admin.request(edit, forged);
    assert.match(rejected.body, /This submission contains unsupported fields/);
    assert.equal(auth.counts.memberUpdates, before);
    assert.deepEqual(auth.directoryRows, snapshot);

    const saved = await admin.request(edit, formData(form, { fullName: "   Dana Profile   " }));
    assert.match(saved.body, /<h1[^>]*>Dana Profile<\/h1>/);
    assert.match(saved.body, /id="member-name-updated"/);
    assert.equal(auth.counts.memberUpdates, before + 1);
    assert.deepEqual(auth.memberUpdateRequests.at(-1), {
      params: { gym_id: "eq." + gymA.id, id: "eq." + activeMember.id, status: "eq.active", updated_at: "eq." + fixtureUpdatedAt },
      body: { full_name: "Dana Profile" },
    });
    assert.deepEqual(auth.directoryRows[0], { ...snapshot[0], full_name: "Dana Profile", updated_at: "2026-11-28T08:00:00.000Z" });
    assert.deepEqual(auth.directoryRows.slice(1), snapshot.slice(1));
    const found = await admin.request(directory(gymA) + "?q=DIR-01");
    assert.ok(found.body.includes('href="' + path + '?q=DIR-01">Dana Profile'));
  });

  await scenario("keeps the directory working while profile grants are pending and fails closed on unconfirmed updates", async () => {
    const reader = await signInTenant("profile-read-pending");
    const list = await reader.request(directory(gymA) + "?q=DIR-01");
    assert.match(list.body, /Member profile access is pending/);
    assert.match(list.body, /Dana Profile/);
    assert.ok(!list.body.includes('href="' + profile(gymA, activeMember)));
    const pendingRead = await reader.request(profile(gymA, activeMember));
    assert.match(pendingRead.body, /<h1[^>]*>Member profile access is pending<\/h1>/);
    assert.doesNotMatch(pendingRead.body, /private fixture profile read privilege/);

    const snapshot = structuredClone(auth.directoryRows);
    const edit = profile(gymA, activeMember) + "?edit=1";
    for (const [identity, message] of [["profile-write-pending", /Write permissions may still be pending/],
      ["profile-edit-race", /This member changed or is no longer editable/]]) {
      const admin = await signInTenant(identity);
      const view = await admin.request(edit);
      const failed = await admin.request(edit, formData(view, { fullName: "Unconfirmed change" }));
      assert.match(failed.body, message);
      assert.doesNotMatch(failed.body, /id="member-name-updated"|private fixture profile write privilege/);
    }
    assert.deepEqual(auth.directoryRows, snapshot);
  });

  await scenario("denies signed-out, wrong-role, cross-gym, revoked, and suspended profile requests and writes", async () => {
    const path = profile(gymA, activeMember) + "?edit=1";
    const admin = await signInTenant("directory-admin");
    const action = await admin.request(path);
    const fields = { fullName: "Unauthorized profile fixture" };
    const before = auth.counts.memberUpdates;
    const guest = browser(origin);
    assertRedirect(await guest.request(path), "/login?status=session-required");
    assertRedirect(await guest.request(path, formData(action, fields)), "/login?status=session-required");
    for (const identity of ["trainer", "member", "other-admin"]) {
      const visitor = await signInTenant(identity);
      const denied = await visitor.request(path);
      assert.match(denied.body, /Workspace access denied/);
      assert.doesNotMatch(denied.body, /Dana Profile|name="fullName"/);
      const submit = await visitor.request(path, formData(action, fields));
      assert.match(submit.body, /Workspace access denied|This member is unavailable for editing/);
    }

    for (const [identity, loseAccess] of [["profile-revocable", auth.revoke], ["profile-suspendable", auth.suspend]]) {
      const visitor = await signInTenant(identity);
      const open = await visitor.request(path);
      loseAccess(identity);
      const denied = await visitor.request(path, formData(open, fields));
      assert.match(denied.body, /Workspace access denied|This member is unavailable for editing/);
    }
    assert.equal(auth.counts.memberUpdates, before);
  });

  await scenario("rejects an edit when the member was archived after the form opened", async () => {
    const admin = await signInTenant("directory-admin");
    const target = auth.directoryRows[1];
    const path = profile(gymA, target) + "?edit=1";
    const open = await admin.request(path);
    target.status = "archived";
    const snapshot = structuredClone(auth.directoryRows);
    const before = auth.counts.memberUpdates;
    const blocked = await admin.request(path, formData(open, { fullName: "Archived change" }));
    assert.match(blocked.body, /Archived members are read-only/);
    assert.doesNotMatch(blocked.body, /id="member-name-updated"|name="fullName"/);
    assert.equal(auth.counts.memberUpdates, before);
    assert.deepEqual(auth.directoryRows, snapshot);
  });

  function settingsEditToken(view) {
    const input = view.body.match(/<input\b(?=[^>]*\bname="editToken")[^>]*>/)?.[0];
    assert.ok(input, "Settings form must carry its original edit token");
    return decodeAttribute(input.match(/\bvalue="([^"]*)"/)?.[1]);
  }

  function settingsForm(view, overrides = {}) {
    const fields = {
      displayName: "  Aster Fitness  ", timezone: "America/New_York", currency: " usd ",
      ...overrides,
    };
    const data = formData(view, { displayName: fields.displayName, timezone: fields.timezone, currency: fields.currency });
    data.set("editToken", settingsEditToken(view));
    for (let day = 0; day < 7; day++) data.set("hours-" + day + "-mode", day === 0 ? "open" : "closed");
    data.set("hours-0-opens", fields.opens ?? "06:30");
    data.set("hours-0-closes", fields.closes ?? "20:30");
    return data;
  }

  await scenario("Gym Admin saves and reloads tenant settings and a stale form cannot overwrite them", async () => {
    const admin = await signInTenant("settings-admin");
    const path = settings(gymA);
    const portalPage = await admin.request(portal(gymA, "admin"));
    assert.ok(portalPage.body.includes('href="' + path + '"'));

    const open = await admin.request(path);
    assert.match(open.body, /<h1[^>]*>Gym Settings<\/h1>/);
    assert.match(open.body, /Saved changes will appear here/);
    assert.match(open.body, /Days start marked closed during setup/);
    assert.match(open.body, /label[^>]+for="hours-6-mode"/);
    assert.equal(auth.settingsRows.size, 0);

    const writesBeforeSave = auth.counts.settingsWrites;
    const saved = await admin.request(path, settingsForm(open));
    assert.match(saved.body, /<h2[^>]*>Settings saved<\/h2>/);
    assert.equal(auth.counts.settingsWrites, writesBeforeSave + 1);
    assert.equal(auth.counts.settingsDirectWrites, 0);
    assert.deepEqual(auth.settingsRows.get(gymA.id), {
      timezone: "America/New_York", currency: "USD", opening_hours: [["06:30", "20:30"], null, null, null, null, null, null],
      updated_at: "2026-11-29T00:00:01.000Z",
    });
    const snapshot = structuredClone(auth.settingsRows.get(gymA.id));
    const stale = await admin.request(path, settingsForm(open, { timezone: "Europe/London" }));
    assert.match(stale.body, /Settings changed since you opened the form/);
    assert.deepEqual(auth.settingsRows.get(gymA.id), snapshot);
    // The authorizing membership read can see a different snapshot from the form query.
    const reader = await signInTenant("settings-stale-membership-name");
    const loaded = await reader.request(path);
    assert.match(loaded.body, /name="displayName"[^>]+value="Aster Fitness"/);
    assert.match(loaded.body, /Recent settings changes/);
    assert.match(loaded.body, /Gym name · Timezone · Currency · Opening hours/);
    assert.match(loaded.body, /name="hours-0-opens"[^>]+value="06:30"/);
    const resaved = await admin.request(path, settingsForm(loaded, { displayName: "Aster Studio", timezone: "Europe/London", currency: "GBP" }));
    assert.match(resaved.body, /<h2[^>]*>Settings saved<\/h2>/);
    assert.equal(auth.settingsRows.get(gymA.id).currency, "GBP");
    assert.match((await admin.request("/account")).body, /Aster Studio/);

    const current = structuredClone(auth.settingsRows.get(gymA.id));
    const invalidStaleDraft = await admin.request(path, settingsForm(loaded, { displayName: " " }));
    assert.match(invalidStaleDraft.body, /Enter a gym display name/);
    assert.equal(settingsEditToken(invalidStaleDraft), settingsEditToken(loaded));
    const staleAfterValidation = await admin.request(path, settingsForm(invalidStaleDraft));
    assert.match(staleAfterValidation.body, /Settings changed since you opened the form/);
    assert.doesNotMatch(staleAfterValidation.body, /name="editToken"/);
    assert.deepEqual(auth.settingsRows.get(gymA.id), current);
    assert.match((await admin.request("/account")).body, /Aster Studio/);
  });

  await scenario("rejects invalid gym settings and privileged fields and reports a pending migration", async () => {
    const admin = await signInTenant("settings-admin");
    const path = settings(gymA);
    const open = await admin.request(path);
    const before = auth.counts.settingsWrites;
    const invalid = await admin.request(path, settingsForm(open, {
      displayName: "  ", timezone: "Mars/Olympus", currency: "ZZZ", opens: "21:00", closes: "06:00",
    }));
    assert.match(invalid.body, /Enter a gym display name/);
    assert.match(invalid.body, /Choose a valid IANA timezone/);
    assert.match(invalid.body, /Choose a supported ISO currency/);
    assert.match(invalid.body, /Closing time must be later on the same day/);
    assert.match(invalid.body, /aria-describedby="hours-0-closes-error" aria-invalid="true"/);

    for (const field of ["slug", "gym_id", "status", "role", "updated_at", "displayName", "editToken"]) {
      const payload = settingsForm(open);
      payload.append(field, "tampered");
      const rejected = await admin.request(path, payload);
      assert.match(rejected.body, /This submission contains unsupported settings/);
    }
    const unconfigured = await signInTenant("settings-read-pending");
    const pending = await unconfigured.request(path);
    assert.match(pending.body, /Settings activation pending/);
    assert.doesNotMatch(pending.body, /name="displayName"|private settings schema detail/);
    assert.equal(auth.counts.settingsWrites, before);
  });

  await scenario("fails a denied atomic settings save without falling back to separate table writes", async () => {
    const admin = await signInTenant("settings-rpc-denied");
    const path = settings(gymA);
    const view = await admin.request(path);
    const snapshot = structuredClone(auth.settingsRows.get(gymA.id));
    const writesBeforeSave = auth.counts.settingsWrites;
    const result = await admin.request(path, settingsForm(view, { displayName: "Unconfirmed rename" }));
    assert.match(result.body, /Settings could not be saved/);
    assert.doesNotMatch(result.body, /Settings saved|private settings writer error/);
    assert.equal(auth.counts.settingsWrites, writesBeforeSave + 1);
    assert.equal(auth.counts.settingsDirectWrites, 0);
    assert.deepEqual(auth.settingsRows.get(gymA.id), snapshot);
    assert.match((await admin.request("/account")).body, /Aster Studio/);
  });

  await scenario("denies signed-out, wrong-role, cross-gym, revoked and suspended settings access", async () => {
    const admin = await signInTenant("settings-admin");
    const path = settings(gymA);
    const context = await admin.request(path);
    const before = { reads: auth.counts.settingsReads, writes: auth.counts.settingsWrites };
    const guest = browser(origin);
    assertRedirect(await guest.request(path), "/login?status=session-required");
    assertRedirect(await guest.request(path, settingsForm(context)), "/login?status=session-required");
    for (const identity of ["trainer", "member", "other-admin", "suspended-admin"]) {
      const visitor = await signInTenant(identity);
      assertDenied(await visitor.request(path), gymA);
      assert.match((await visitor.request(path, settingsForm(context))).body, /Workspace access denied|Gym Admin access is required/);
    }
    assert.deepEqual({ reads: auth.counts.settingsReads, writes: auth.counts.settingsWrites }, before);
    for (const [identity, revoke] of [["settings-revocable", auth.revoke], ["settings-suspendable", auth.suspend]]) {
      const visitor = await signInTenant(identity);
      const open = await visitor.request(path);
      revoke(identity);
      const rejected = await visitor.request(path, settingsForm(open));
      assert.match(rejected.body, /Workspace access denied|Gym Admin access is required/);
    }
    assert.equal(auth.counts.settingsWrites, before.writes);
    assert.equal(auth.settingsRows.get(gymA.id).currency, "GBP");
    assert.equal(auth.settingsRows.has(gymB.id), false);
  });

  function createPlanForm(view, overrides = {}) {
    const values = { name: "  Foundation  ", description: "  Studio access  ", duration: "1", price: "149.99", status: "active", ...overrides };
    const form = formData(view, { name: values.name, price: values.price });
    const currency = view.body.match(/<input\b(?=[^>]*\bname="reviewedCurrency")[^>]*>/)?.[0]?.match(/\bvalue="([A-Z]{3})"/)?.[1];
    assert.ok(currency, "The plan form must carry its reviewed currency");
    for (const [key, value] of Object.entries({ reviewedCurrency: currency, ...values })) form.set(key, value);
    return form;
  }

  function planStatusForm(view, label) {
    const form = [...view.body.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)]
      .find(([candidate]) => candidate.includes('aria-label="' + label + '"'));
    assert.ok(form, "Expected an accessible status action for " + label);
    return formData({ body: form[0] }, {});
  }

  await scenario("creates exact tenant prices and preserves terms on plan status changes", async () => {
    const admin = await signInTenant("settings-admin");
    const path = plans(gymA);
    assert.ok((await admin.request(portal(gymA, "admin"))).body.includes('href="' + path + '"'));
    const empty = await admin.request(path);
    assert.match(empty.body, /No plans yet/);
    assert.match(empty.body, /Plan price \(GBP\)/);
    assert.match((await admin.request(path, createPlanForm(empty))).body, /Membership plan created/);
    const created = auth.planRows[0];
    assert.deepEqual({ ...created, id: undefined }, {
      gym_id: gymA.id, name: "Foundation", description: "Studio access", duration_months: 1,
      price_minor: 14999, currency: "GBP", currency_minor_digits: 2, status: "active", updated_at: fixtureUpdatedAt, id: undefined,
    });
    const view = await admin.request(path);
    assert.match(view.body, /GBP 149\.99/);
    assert.match((await admin.request(path, createPlanForm(view, { name: "Custom block", duration: "custom", customMonths: "6", price: "0.01",
      status: "inactive", benefits: "  Equipment orientation  \nLocker access" }))).body, /Membership plan created/);
    assert.deepEqual(auth.planRows.find(row=>row.name==="Custom block").benefits,["Equipment orientation","Locker access"]);
    const original = structuredClone(created);
    const deactivate = planStatusForm(view, "Deactivate Foundation");
    assert.match((await admin.request(path, deactivate)).body, /Plan deactivated/);
    assert.equal(created.status, "inactive");
    assert.match((await admin.request(path, planStatusForm(view, "Deactivate Foundation"))).body, /This plan changed or is unavailable/);
    const inactive = await admin.request(path);
    assert.match((await admin.request(path, planStatusForm(inactive, "Reactivate Foundation"))).body, /Plan activated/);
    assert.deepEqual({ ...created, updated_at: original.updated_at }, original);
  });

  await scenario("rejects invalid catalogue fields, duplicate names, currency changes and protected fields", async () => {
    const admin = await signInTenant("settings-admin");
    const path = plans(gymA);
    const view = await admin.request(path);
    const before = auth.counts.planInserts;
    const invalid = await admin.request(path, createPlanForm(view, { duration: "custom", customMonths: "61", price: "12.345" }));
    assert.match(invalid.body, /Enter 1 to 60 whole months/);
    assert.match(invalid.body, /up to 2 decimal places/);
    assert.match((await admin.request(path, createPlanForm(view, { price: "0.00", status: "inactive" }))).body, /Enter a positive amount/);
    assert.match((await admin.request(path,createPlanForm(view,{benefits:"x".repeat(161)}))).body,/Enter up to eight benefits/);
    for (const [field, val] of [["gym_id", gymB.id], ["price_minor", "10"], ["currency", "USD"], ["id", randomUUID()]]) {
      const poisoned = createPlanForm(view, { name: "Tampered plan" });
      poisoned.append(field, val);
      assert.match((await admin.request(path, poisoned)).body, /submission contains unsupported fields/);
    }
    const otherAdmin = await signInTenant("other-admin");
    const otherPath = plans(gymB);
    auth.settingsRows.set(gymB.id, { currency: "GBP" });
    try {
      const staleCurrency = createPlanForm(await otherAdmin.request(otherPath), { name: "Old currency" });
      auth.settingsRows.set(gymB.id, { currency: "USD" });
      assert.match((await otherAdmin.request(otherPath, staleCurrency)).body, /gym’s currency changed/);
    } finally {
      auth.settingsRows.delete(gymB.id);
    }
    assert.equal(auth.counts.planInserts, before);
    assert.match((await admin.request(path, createPlanForm(view, { name: "foundation" }))).body, /An active plan with this name already exists/);
    assert.match((await admin.request(path, createPlanForm(view, { name: "custom BLOCK" }))).body, /Membership plan created/);
    const replacementView = await admin.request(path);
    assert.match((await admin.request(path, planStatusForm(replacementView, "Reactivate Custom block"))).body,
      /An active plan already uses this name/);
    assert.equal(auth.planRows.find((row) => row.name === "Custom block").status, "inactive");
    const statusAttack = planStatusForm(view, "Deactivate Foundation");
    statusAttack.append("price_minor", "1");
    const beforeUpdates = auth.counts.planUpdates;
    assert.match((await admin.request(path, statusAttack)).body, /This submission is invalid/);
    assert.equal(auth.counts.planUpdates, beforeUpdates);
    assert.equal(auth.planRows[0].price_minor, 14999);
  });

  await scenario("locks gym currency through the settings RPC and allows other settings to save", async () => {
    const admin = await signInTenant("settings-admin");
    const path = settings(gymA);
    const before = structuredClone(auth.settingsRows.get(gymA.id));
    const view = await admin.request(path);
    const rejected = await admin.request(path, settingsForm(view, { currency: "USD", displayName: "Blocked rename" }));
    assert.match(rejected.body, /Currency is locked once the gym has a membership plan/);
    assert.deepEqual(auth.settingsRows.get(gymA.id), before);
    assert.match((await admin.request("/account")).body, /Aster Studio/);
    const saved = await admin.request(path, settingsForm(view, { currency: "GBP", displayName: "Aster Studio", timezone: "Europe/Paris" }));
    assert.match(saved.body, /Settings saved/);
    assert.equal(auth.settingsRows.get(gymA.id).timezone, "Europe/Paris");
    assert.equal(auth.settingsRows.get(gymA.id).currency, "GBP");
  });

  await scenario("uses zero and three-decimal gym currencies and handles unconfigured and pending catalogues", async () => {
    auth.settingsRows.set(gymB.id, { currency: "JPY" });
    auth.settingsRows.set(kuwaitGym.id, { currency: "KWD" });
    const japanese = await signInTenant("other-admin");
    const japanPath = plans(gymB);
    const japaneseForm = await japanese.request(japanPath);
    assert.doesNotMatch(japaneseForm.body, /Foundation|GBP 149/);
    assert.match((await japanese.request(japanPath, createPlanForm(japaneseForm, { price: "500.0" }))).body, /whole amount/);
    assert.match((await japanese.request(japanPath, createPlanForm(japaneseForm, { price: "500" }))).body, /Membership plan created/);
    assert.match((await japanese.request(japanPath)).body, /JPY 500/);
    const kuwaiti = await signInTenant("plans-kwd");
    const kuwaitPath = plans(kuwaitGym);
    const kuwaitiForm = await kuwaiti.request(kuwaitPath);
    assert.match((await kuwaiti.request(kuwaitPath, createPlanForm(kuwaitiForm, { price: "1.235" }))).body, /Membership plan created/);
    assert.match((await kuwaiti.request(kuwaitPath)).body, /KWD 1\.235/);
    const unconfigured = await signInTenant("plans-unconfigured");
    assert.match((await unconfigured.request(plans(emptyGym))).body, /Set your gym currency/);
    const pending = await signInTenant("plans-pending");
    const pendingPage = await pending.request(plans(gymA));
    assert.match(pendingPage.body, /Catalogue activation pending/);
    assert.doesNotMatch(pendingPage.body, /name="reviewedCurrency"/);
  });

  await scenario("denies wrong roles, cross-gym, signed-out, revoked and suspended plan access", async () => {
    const admin = await signInTenant("settings-admin");
    const path = plans(gymA);
    const view = await admin.request(path);
    const before = { reads: auth.counts.planReads, inserts: auth.counts.planInserts, updates: auth.counts.planUpdates };
    const guest = browser(origin);
    assertRedirect(await guest.request(path), "/login?status=session-required");
    assertRedirect(await guest.request(path, createPlanForm(view)), "/login?status=session-required");
    for (const identity of ["trainer", "member", "other-admin", "suspended-admin"]) {
      const visitor = await signInTenant(identity);
      assertDenied(await visitor.request(path), gymA);
      assert.match((await visitor.request(path, createPlanForm(view))).body, /Workspace access denied|Gym Admin access is required/);
      assert.match((await visitor.request(path, planStatusForm(view, "Deactivate Foundation"))).body, /Workspace access denied|verify Gym Admin access/);
    }
    assert.deepEqual({ reads: auth.counts.planReads, inserts: auth.counts.planInserts, updates: auth.counts.planUpdates }, before);
    for (const [identity, disable] of [["plans-revocable", auth.revoke], ["plans-suspendable", auth.suspend]]) {
      const visitor = await signInTenant(identity);
      const editable = await visitor.request(path);
      disable(identity);
      assert.match((await visitor.request(path, createPlanForm(editable))).body, /Workspace access denied|Gym Admin access is required/);
      assert.match((await visitor.request(path, planStatusForm(editable, "Deactivate Foundation"))).body, /Workspace access denied|verify Gym Admin access/);
    }
    assert.equal(auth.counts.planInserts, before.inserts);
    assert.equal(auth.counts.planUpdates, before.updates);
  });

  const assignmentEditor = profile(assignmentGym, assignmentMember) + "?membership=manage";
  const selectedPlan = "e6700000-0000-4000-8000-000000000001";
  const retiredPlan = "e6700000-0000-4000-8000-000000000002";
  function assignmentForm(view, overrides = {}) {
    return formData(view, { planId: selectedPlan, startsOn: "2024-01-31", ...overrides });
  }

  await scenario("assigns and renews a member with exact snapshots and a protected append-only timeline", async () => {
    const admin = await signInTenant("assignment-admin");
    const profilePath = profile(assignmentGym, assignmentMember);
    const pending = await admin.request(profilePath);
    assert.ok(pending.body.includes("Memberships are pending database activation"),
      "Expected a pending membership section on the authorized profile, HTTP " + pending.status);
    auth.settingsRows.set(assignmentGym.id, { timezone: "Europe/Paris", currency: "GBP" });
    auth.assignmentState.ready = true;
    const fixtureTerms = { gym_id: assignmentGym.id, duration_months: 1, price_minor: 200000, currency: "GBP", currency_minor_digits: 2 };
    auth.planRows.push(
      { ...fixtureTerms, id: selectedPlan, name: "Assignment Monthly", status: "active" },
      { ...fixtureTerms, id: retiredPlan, name: "Retired Assignment Plan", status: "inactive" },
      { ...fixtureTerms, id: randomUUID(), name: "Replacement Plan", status: "active" },
    );
    const empty = await admin.request(assignmentEditor);
    assert.match(empty.body, /No membership terms yet/);
    assert.match(empty.body, /Assignment Monthly/);
    assert.doesNotMatch(empty.body, /Retired Assignment Plan/);
    assert.match(empty.body, /does not record a payment/);

    const before = auth.assignmentState.calls;
    assert.match((await admin.request(assignmentEditor, assignmentForm(empty, { startsOn: "2025-02-29" }))).body, /Enter a valid start date/);
    for (const field of ["price_minor", "member_id", "gym_id", "previous_id", "ends_before", "planId"]) {
      const tampered = assignmentForm(empty);
      tampered.append(field, "forged");
      assert.match((await admin.request(assignmentEditor, tampered)).body, /This submission is invalid/);
    }
    assert.equal(auth.assignmentState.calls, before);
    assert.match((await admin.request(assignmentEditor, assignmentForm(empty, { planId: retiredPlan }))).body,
      /Check that the member and plan are active/);
    assert.match((await admin.request(assignmentEditor, assignmentForm(empty))).body, /Membership assigned/);
    assert.equal(auth.assignmentRows.length, 1);
    const original = structuredClone(auth.assignmentRows[0]);
    assert.equal(original.starts_on, "2024-01-31");
    assert.equal(original.ends_before, "2024-02-29");
    assert.equal(original.price_minor, 200000);
    assert.equal(original.previous_id, null);
    assert.match((await admin.request(assignmentEditor, assignmentForm(empty, { startsOn: "2024-06-01" }))).body,
      /The membership timeline changed/);
    assert.equal(auth.assignmentRows.length, 1);

    const renewal = await admin.request(assignmentEditor);
    assert.match(renewal.body, /Renew membership/);
    assert.match((await admin.request(assignmentEditor, assignmentForm(renewal, { startsOn: "2024-02-28" }))).body, /would overlap/);
    assert.match((await admin.request(assignmentEditor, assignmentForm(renewal, { startsOn: "2024-02-29" }))).body, /Membership renewed/);
    assert.equal(auth.assignmentRows[1].ends_before, "2024-03-29");
    assert.equal(auth.assignmentRows[1].previous_id, original.id);
    const recent = await admin.request(assignmentEditor);
    const today = calendarDateInZone(auth.settingsRows.get(assignmentGym.id).timezone);
    assert.match((await admin.request(assignmentEditor, assignmentForm(recent, { startsOn: today }))).body, /Membership renewed/);
    auth.planRows.find((row) => row.id === selectedPlan).status = "inactive";
    const history = await admin.request(profilePath);
    assert.match(history.body, /Current membership/);
    assert.match(history.body, /Membership history/);
    assert.match(history.body, /Initial term/);
    assert.match(history.body, /GBP 2,000\.00/);
    assert.deepEqual(auth.assignmentRows[0], original, "renewal and plan deactivation leave the previous term intact");
    const registerPath = portal(assignmentGym, "admin") + "/memberships";
    const register = await admin.request(registerPath + "?status=current&q=" + assignmentMember.member_number);
    assert.match(register.body, /Membership register/);
    assert.match(register.body, /GBP 2,000\.00/);
    assert.match(register.body, /expiry exclusive/);
    const termPath = registerPath + "/" + auth.assignmentRows[1].id;
    const termDetails = await admin.request(termPath);
    assert.match(termDetails.body,/Stored term/);
    assert.match(termDetails.body,/No billable obligation has been recorded/);
    assert.match(termDetails.body,new RegExp(registerPath+"/"+original.id));
    assert.match(termDetails.body,/Next term/);
    const expiryFilter=await admin.request(registerPath+"?"+new URLSearchParams({plan:selectedPlan,from:"2024-02-01",to:"2024-02-29",sort:"expiry"}));
    assert.match(expiryFilter.body,/No recognized obligation/);
    assert.match(expiryFilter.body,new RegExp(registerPath+"/"+original.id));
    assert.doesNotMatch(expiryFilter.body,new RegExp(registerPath+"/"+auth.assignmentRows[1].id));
    assertDenied(await (await signInTenant("other-admin")).request(termPath),assignmentGym);
    assert.match((await admin.request(registerPath + "?status=expired&q=nonexistent")).body, /No membership terms match/);
    assertDenied(await (await signInTenant("assignment-trainer")).request(registerPath), assignmentGym);
    assertDenied(await (await signInTenant("other-admin")).request(registerPath), assignmentGym);
    assert.match((await admin.request(profilePath + "?membershipPage=2")).body, /No membership terms on this page/);
    assert.equal(auth.assignmentRows.length, 3);
  });

  await scenario("rejects signed-out, cross-gym, wrong-role, archived, revoked and suspended membership actions", async () => {
    const admin = await signInTenant("assignment-admin");
    const view = await admin.request(assignmentEditor);
    const initial = auth.assignmentState.calls;
    const guest = browser(origin);
    assertRedirect(await guest.request(assignmentEditor, assignmentForm(view)), "/login?status=session-required");
    for (const identity of ["assignment-trainer", "assignment-customer", "other-admin", "suspended-admin"]) {
      const visitor = await signInTenant(identity);
      assertDenied(await visitor.request(assignmentEditor), assignmentGym);
      assert.match((await visitor.request(assignmentEditor, assignmentForm(view))).body, /Workspace access denied|unavailable for membership changes/);
    }
    assert.match((await admin.request(profile(assignmentGym, foreignMember))).body, /Member not found/);
    const archived = await admin.request(profile(assignmentGym, archivedAssignmentMember) + "?membership=manage");
    assert.match(archived.body, /Archived members can only view their membership history/);
    assert.doesNotMatch(archived.body, /name="planId"/);
    const member = auth.directoryRows.find((row) => row.id === assignmentMember.id);
    member.status = "archived";
    try {
      assert.match((await admin.request(assignmentEditor, assignmentForm(view))).body, /Archived members cannot receive memberships/);
    } finally { member.status = "active"; }
    for (const [name, revoke] of [["assignment-revocable", auth.revoke], ["assignment-suspendable", auth.suspend]]) {
      const visitor = await signInTenant(name);
      const open = await visitor.request(assignmentEditor);
      revoke(name);
      assert.match((await visitor.request(assignmentEditor, assignmentForm(open))).body, /Workspace access denied|unavailable for membership changes/);
    }
    assert.equal(auth.assignmentState.calls, initial);
    assert.equal(auth.assignmentRows.length, 3);
  });

  const attendance = (gym, query = "") => portal(gym, "admin") + "/attendance" + query;

  await scenario("attendance searches by name and number, records once, filters local dates and rejects stale submissions", async () => {
    const admin = await signInTenant("attendance-admin");
    const zone = "Pacific/Kiritimati";
    auth.settingsRows.set(gymA.id, { ...auth.settingsRows.get(gymA.id), timezone: zone });
    const today = calendarDateInZone(zone);
    const path = attendance(gymA, "?lookup=" + activeMember.member_number);
    assert.match((await admin.request(path)).body, /Attendance activation pending/);
    auth.attendanceState.ready = true;
    auth.attendanceState.delayed = true;
    const initial = await admin.request(path);
    auth.attendanceState.delayed = false;
    assert.match(initial.body, /Loading attendance/);
    assert.match(initial.body, /No check-ins yet/);
    assert.match(initial.body, /Pacific\/Kiritimati/);
    assert.match(initial.body, /Mark present/);
    const checkIn = (id = activeMember.id, overrides = {}) => {
      const form = formData(initial, { memberId: id });
      for (const [field, value] of Object.entries(overrides)) form.append(field, value);
      return form;
    };

    const before = auth.attendanceState.calls;
    assert.match((await admin.request(path, checkIn(activeMember.id, { gymId: gymB.id, checked_in_at: "2024-01-01" }))).body, /submission is invalid/);
    assert.match((await admin.request(path, checkIn("invalid"))).body, /Choose an active member/);
    assert.equal(auth.attendanceState.calls, before);
    assert.match((await admin.request(path, checkIn(foreignMember.id))).body, /require an active member in this gym/);
    assert.match((await admin.request(path, checkIn(archivedMember.id))).body, /require an active member in this gym/);

    const two = await Promise.all([admin.request(path, checkIn()), admin.request(path, checkIn())]);
    assert.equal(two.filter((result) => /Check-in recorded\./.test(result.body)).length, 1);
    assert.equal(two.filter((result) => /already checked in today/.test(result.body)).length, 1);
    assert.equal(auth.attendanceRows.length, 1);
    assert.equal(auth.attendanceRows[0].attendance_date, today);
    assert.equal(auth.attendanceRows[0].timezone, zone);

    auth.settingsRows.get(gymA.id).timezone = "Pacific/Honolulu";
    assert.match((await admin.request(path, checkIn())).body, /local date changed/);
    auth.settingsRows.get(gymA.id).timezone = zone;
    assert.equal(auth.attendanceRows.length, 1);
    const historical = { gym_id: gymA.id, member_id: archivedMember.id, attendance_date: "2024-03-01", checked_in_at: "2024-03-01T10:00:00Z", timezone: "UTC" };
    auth.attendanceRows.push(historical);
    const currentName = auth.directoryRows.find((member) => member.id === activeMember.id).full_name;
    assert.match((await admin.request(attendance(gymA, "?q=" + encodeURIComponent(currentName)))).body, /Recorded check-ins/);
    assert.match((await admin.request(attendance(gymA, "?date=2024-03-01&q=" + archivedMember.member_number))).body, /Recorded check-ins/);
    assert.match((await admin.request(attendance(gymA, "?date=2024-03-01&q=" + activeMember.member_number))).body, /No matching check-ins/);
    assert.match((await admin.request(attendance(gymA, "?date=recent"))).body, /2024-03-01/);
    const exportPath = path.split("?")[0] + "/export";
    const csv = await admin.request(exportPath + "?date=2024-03-01&q=" + archivedMember.member_number);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("cache-control"), /no-store/);
    assert.match(csv.headers.get("content-type"), /text\/csv/);
    assert.ok(csv.body.includes(archivedMember.member_number));
    assert.ok(!csv.body.includes(activeMember.member_number));
    assert.match(csv.body, /2024-03-01T10:00:00Z/);
    assert.equal((await admin.request(exportPath + "?date=recent&date=2024-03-01")).status, 400);
    assert.equal((await (await signInTenant("other-admin")).request(exportPath + "?date=recent")).status, 403);
    assert.match((await admin.request(attendance(gymA, "?lookup=" + archivedMember.member_number))).body, /No active members match this search/);
    auth.attendanceState.failure = true;
    const failure = await admin.request(path);
    auth.attendanceState.failure = false;
    assert.match(failure.body, /Attendance could not be loaded/);
    assert.doesNotMatch(failure.body, /fixture_private_attendance_error/);
    assert.deepEqual(auth.attendanceRows[1], historical, "Historical attendance remains intact");
  });

  await scenario("records a gym-scoped checkout and shows the saved duration to the linked member", async () => {
    const priorRows = auth.attendanceRows.slice();
    const previous = { ...auth.attendanceState };
    const start = new Date(Date.now() - 3 * 3_600_000).toISOString();
    const day = start.slice(0, 10);
    const open = { gym_id: gymA.id, member_id: activeMember.id, attendance_date: day,
      checked_in_at: start, timezone: "UTC", session_tracked: true, checked_out_at: null };
    const other = { ...open, gym_id: gymB.id, member_id: foreignMember.id };
    Object.assign(auth.attendanceState, { ready: true, visitsEnabled: true });
    auth.attendanceRows.splice(0, auth.attendanceRows.length, open, other);
    const ctx = auth.dashboardContexts.get(tenantEmail("dashboard-member") + gymA.id).context;
    const priorLink = ctx.member_id;
    ctx.member_id = activeMember.id;
    try {
      const admin = await signInTenant("attendance-admin");
      const page = await admin.request(attendance(gymA, "?date=recent"));
      assert.match(page.body, /Currently inside/);
      assert.match(page.body, /Open visit/);
      assert.doesNotMatch(page.body, new RegExp(foreignMember.id));
      const ref = JSON.stringify({ member: activeMember.id, day, start });
      const submit = () => formData(page, { visit: ref }, "Check out");
      const member = await signInTenant("dashboard-member");
      assert.match((await member.request(attendance(gymA), submit())).body, /Workspace access denied|Gym Admin access is required/);
      assert.equal(auth.attendanceState.checkouts, previous.checkouts);
      assert.match((await admin.request(attendance(gymA), submit())).body, /Checkout recorded/);
      assert.match((await admin.request(attendance(gymA), submit())).body, /This visit has changed/);
      assert.equal(auth.attendanceState.checkouts, previous.checkouts + 2);
      assert.equal(other.checked_out_at, null);
      const own = await member.request(portal(gymA, "member") + "/attendance");
      assert.ok(own.body.includes(open.checked_out_at));
      assert.match(own.body, /3 hr/);
      assert.doesNotMatch(own.body, /Correct visit times/);
    } finally {
      auth.attendanceRows.splice(0, auth.attendanceRows.length, ...priorRows);
      Object.assign(auth.attendanceState, previous);
      ctx.member_id = priorLink;
    }
  });

  await scenario("saves attendance rules with a revision and displays scoped correction and duration evidence", async () => {
    const previous = { ...auth.attendanceState };
    const settingsPath=portal(gymA,"admin")+"/settings";
    const admin=await signInTenant("attendance-admin");
    const customer=await signInTenant("dashboard-member");
    const previousSettings=auth.settingsRows.get(gymA.id);
    const today=calendarDateInZone("UTC");
    const config={gym:gymA.id,enabled:false,grace:0,revision:"2026-06-01T10:00:00Z"};
    const evidence={id:randomUUID(),reason:"Confirmed revision by staff",corrected_by_you:true,
      previous_in:today+"T06:00:00Z",previous_out:today+"T07:00:00Z",revised_in:today+"T06:00:00Z",
      revised_out:today+"T07:15:00Z",occurred_at:today+"T08:00:00Z"};
    Object.assign(auth.attendanceState,{ready:true,review:config,correctionRows:[{gym:gymA.id,member:activeMember.id,day:today,evidence}]});
    auth.settingsRows.set(gymA.id,{ timezone:"UTC",currency:"USD",opening_hours:Array(7).fill(null),updated_at:config.revision });
    try {
      const page=await admin.request(settingsPath);
      assert.match(page.body,/Attendance settings/);
      const submitted=()=>formData(page,{ tracking:"enabled",grace:"2",revision:"2026-06-01T10:00:00Z" });
      assert.match((await admin.request(settingsPath,submitted())).body,/Attendance settings saved/);
      assert.equal(config.grace,2);
      assert.equal(config.enabled,true);
      assert.match((await admin.request(settingsPath,submitted())).body,/A newer settings revision/);
      const correction=attendance(gymA,"?correctionMember="+activeMember.id+"&correctionDate="+today);
      const own=await admin.request(correction);
      assert.match(own.body,/Confirmed revision by staff/);
      assert.ok(own.body.includes(evidence.revised_out));
      assertDenied(await customer.request(correction),gymA);
      const query="?view=attendance&from="+today+"&to="+today;
      assert.match((await admin.request(portal(gymA,"admin")+"/reports"+query)).body,/Average known minutes/);
      const csv=await admin.request(portal(gymA,"admin")+"/reports/export"+query);
      assert.equal(csv.status,200);
      assert.match(csv.body,/"Average known minutes","",75/);
      assert.match(csv.body,/"Unknown durations","",2/);
    } finally {
      Object.assign(auth.attendanceState,previous);
      if (previousSettings) auth.settingsRows.set(gymA.id,previousSettings);
      else auth.settingsRows.delete(gymA.id);
    }
  });

  await scenario("attendance portal denies unauthorized requests and shows only a Member’s own tenant-scoped visits", async () => {
    auth.attendanceState.ready = true;
    auth.settingsRows.set(gymA.id, { ...auth.settingsRows.get(gymA.id), timezone: "UTC" });
    const ownVisit = { gym_id: gymA.id, member_id: activeMember.id, attendance_date: "2024-02-29", checked_in_at: "2024-02-29T11:00:00Z", timezone: "UTC" };
    const otherVisit = { gym_id: gymA.id, member_id: attendanceOtherMember.id, attendance_date: "2024-03-01", checked_in_at: "2024-03-01T10:00:00Z", timezone: "UTC" };
    const foreignVisit = { ...otherVisit, gym_id: gymB.id, member_id: foreignMember.id };
    const expectedVisits = [ownVisit, otherVisit, foreignVisit];
    auth.attendanceRows.splice(0, auth.attendanceRows.length, ...expectedVisits);

    const admin = await signInTenant("attendance-admin");
    const path = attendance(gymA, "?lookup=" + activeMember.member_number);
    const page = await admin.request(path);
    const submit = () => formData(page, { memberId: activeMember.id });
    const baseline = auth.attendanceState.calls;
    const guest = browser(origin);
    assertRedirect(await guest.request(path), "/login?status=session-required");
    assertRedirect(await guest.request(path, submit()), "/login?status=session-required");
    for (const [identity, gym] of [
      ["trainer", gymA], ["other-admin", gymA], ["directory-revoked", gymA], ["suspended-admin", suspendedGym],
    ]) {
      const visitor = await signInTenant(identity);
      assertDenied(await visitor.request(attendance(gym)), gym);
      assert.match((await visitor.request(path, submit())).body, /Workspace access denied|Gym Admin access is required/);
    }

    const customer = await signInTenant("dashboard-member");
    auth.dashboardContexts.get(tenantEmail("dashboard-member") + gymA.id).context.member_id = activeMember.id;
    const memberPage = await customer.request(portal(gymA, "member") + "?memberId=" + foreignMember.id);
    const adminAttendance=await admin.request(profile(gymA,activeMember)+"?section=attendance&visitFrom=2024-02-01&visitTo=2024-02-29");
    assert.match(adminAttendance.body,/2024-02-29/);
    assert.doesNotMatch(adminAttendance.body,/2024-03-01/);
    const adminPayments=await admin.request(profile(gymA,activeMember)+"?section=payments");
    assert.match(adminPayments.body,/Payment history/);
    assert.doesNotMatch(adminPayments.body,/QA private cash drawer memo/);
    assertDenied(await customer.request(profile(gymA,activeMember)+"?section=payments"),gymA);
    const personalPath = portal(gymA,"member") + "/attendance";
    const february = await customer.request(personalPath+"?month=2024-02");
    assert.match(february.body,/2024-02-29/);
    assert.doesNotMatch(february.body,/2024-03-01/);
    assert.match((await customer.request(personalPath+"?from=2024-03-01&to=2024-03-31")).body,/No visits in this period/);
    assert.match((await customer.request(personalPath+"?from=2024-04-01&to=2024-03-31")).body,/Choose one valid month/);
    assert.match(memberPage.body, /Your check-ins/);
    assert.match(memberPage.body.replaceAll("<!-- -->", ""), /1 total check-in/);
    assert.ok(memberPage.body.includes(ownVisit.checked_in_at));
    assert.doesNotMatch(memberPage.body, /2024-03-01T10:00:00Z/);
    assert.doesNotMatch(memberPage.body, /Mark present/);
    assert.match((await customer.request(portal(gymB, "member"))).body, /No attendance recorded/);
    assertDenied(await customer.request(path), gymA);
    assert.match((await customer.request(path, submit())).body, /Workspace access denied|Gym Admin access is required/);
    for (const [name, gym] of [["dashboard-revoked", gymA], ["dashboard-suspended", suspendedGym]]) {
      const visitor = await signInTenant(name);
      assertDenied(await visitor.request(portal(gym, "member")), gym);
    }
    const anonymous = browser(origin);
    const login = await anonymous.request("/login");
    await anonymous.request("/login", formData(login, { email: tenantEmail("dashboard-anonymous"), password: fixturePassword }));
    assertRedirect(await anonymous.request(portal(gymA, "member")), "/login?status=session-required");
    assert.equal(auth.attendanceState.calls, baseline, "Denied application requests never reach the attendance RPC");
    assert.deepEqual(auth.attendanceRows, expectedVisits);
  });

  await scenario("changes membership access with a verified Gym Admin and preserves the purchased term", async () => {
    const admin=await signInTenant("attendance-admin");
    const customer=await signInTenant("dashboard-member");
    const term={id:randomUUID(),gym_id:gymA.id,member_id:activeMember.id,previous_id:null,
      plan_name:"Lifecycle fixture term",duration_months:1,price_minor:1000,currency:"USD",currency_minor_digits:2,
      starts_on:calendarDateInZone("UTC"),ends_before:membershipEndDate(calendarDateInZone("UTC"),1),
      access_state:"available",access_revision:0,access_changed_at:null,purchased_benefits:["Stored lifecycle benefit"]};
    const previous=auth.assignmentState.ready;
    const dashboard=auth.dashboardContexts.get(tenantEmail("dashboard-member")+gymA.id);
    const oldMember=dashboard.context.member_id;
    const oldZone=dashboard.context.timezone;
    const history=dashboard.rows.slice();
    const oldSettings=auth.settingsRows.get(gymA.id);
    auth.assignmentRows.push(term);
    auth.assignmentState.ready=true;
    dashboard.context.member_id=activeMember.id;
    dashboard.context.timezone="UTC";
    dashboard.rows.splice(0,dashboard.rows.length,term);
    auth.settingsRows.set(gymA.id,{...oldSettings,timezone:"UTC"});
    const path=portal(gymA,"admin")+"/memberships/"+term.id;
    const memberPath=portal(gymA,"member")+"/membership";
    const fields=(action,revision)=>({action,revision:String(revision),reason:"Synthetic lifecycle reason",confirm:"yes"});
    try {
      const page=await admin.request(path);
      assert.match(page.body,/Membership access/);
      const suspend=()=>formData(page,fields("suspend",0));
      const wrong=await customer.request(path,suspend());
      assert.match(wrong.body,/Workspace access denied|Active Gym Admin access is required/);
      assert.equal(term.access_revision,0);
      assert.match((await admin.request(path,suspend())).body,/Membership access updated/);
      assert.equal(term.access_state,"suspended");
      assert.match((await admin.request(path,suspend())).body,/term can no longer be changed/);
      const member=await customer.request(memberPath);
      assert.match(member.body,/data-membership-status="Suspended"/);
      assert.doesNotMatch(member.body,/Synthetic lifecycle reason/);
      const suspended=await admin.request(path);
      assert.match(suspended.body,/Synthetic lifecycle reason/);
      assert.match((await admin.request(path,formData(suspended,fields("resume",1)))).body,/Membership access updated/);
      const resumed=await admin.request(path);
      assert.match((await admin.request(path,formData(resumed,fields("cancel",2)))).body,/Membership access updated/);
      assert.match((await customer.request(memberPath)).body,/data-membership-status="Cancelled"/);
      assert.equal(term.price_minor,1000);
      assert.deepEqual(term.purchased_benefits,["Stored lifecycle benefit"]);
      assert.equal(auth.assignmentState.lifecycleEvents.filter(event=>event.term===term.id).length,3);
    } finally {
      auth.assignmentRows.splice(auth.assignmentRows.indexOf(term),1);
      dashboard.rows.splice(0,dashboard.rows.length,...history);
      dashboard.context.member_id=oldMember;
      dashboard.context.timezone=oldZone;
      auth.settingsRows.set(gymA.id,oldSettings);
      auth.assignmentState.ready=previous;
    }
  });

  if (process.env.STUDIO_INTEGRATION_BROWSER_SMOKE === "1") {
    assert.equal(globalThis[Symbol.for("studio.integration.loopback")],true,"Browser QA requires the guarded fixture");
    const { verifySyntheticBrowser } = await import("./synthetic-browser-smoke.mjs");
    auth.attendanceState.review = { gym:gymA.id,enabled:false,grace:0,revision:"2026-06-01T10:00:00Z" };
    const base=portal(gymA,"admin");
    const day=calendarDateInZone("UTC");
    auth.settingsRows.set(gymA.id,{...auth.settingsRows.get(gymA.id),timezone:"UTC",currency:"USD"});
    auth.attendanceState.ready=true;
    // The browser phase owns these in-memory day fixtures. Earlier HTTP scenarios may use the same date.
    const browserAttendanceMember=auth.directoryRows.find(row=>row.gym_id===gymA.id && row.member_number==="DIR-08");
    browserAttendanceMember.contact_phone="+12025550142";
    Object.assign(auth.attendanceState,{browserMember:browserAttendanceMember.id,visitsEnabled:true,correctionRows:[]});
    const earlierAttendance=auth.attendanceRows.filter(row=>row.gym_id!==gymA.id || row.attendance_date!==day);
    auth.attendanceRows.splice(0,auth.attendanceRows.length,...earlierAttendance);
    auth.attendanceRows.push({gym_id:gymA.id,member_id:activeMember.id,attendance_date:day,checked_in_at:day+"T10:00:00Z",
      checked_out_at:day+"T10:35:00Z",session_tracked:true,timezone:"UTC"});
    auth.attendanceRows.push({gym_id:gymA.id,member_id:attendanceOtherMember.id,attendance_date:day,checked_in_at:day+"T13:47:00Z",timezone:"UTC"});
    auth.dashboardContexts.get(tenantEmail("dashboard-member")+gymA.id).context.member_id=activeMember.id;
    auth.assignmentState.ready=true;
    const termId=randomUUID();
    const browserPlanId=randomUUID();
    auth.planRows.push({id:browserPlanId,gym_id:gymA.id,name:"Browser lifecycle plan",duration_months:1,price_minor:1000,
      currency:"USD",currency_minor_digits:2,status:"active"});
    auth.assignmentRows.push({id:termId,gym_id:gymA.id,member_id:activeMember.id,previous_id:null,
      plan_id:browserPlanId,plan_name:"Browser lifecycle term",duration_months:1,price_minor:1000,currency:"USD",currency_minor_digits:2,
      starts_on:day,ends_before:membershipEndDate(day,1),access_state:"available",access_revision:0,access_changed_at:null});
    const receipt={...auth.billing.term,id:randomUUID(),obligation_id:auth.billing.term.id,receipt_number:"831",
      amount_minor:"500",method:"bank_transfer",reference:null,reversal_of:null,currency:"USD",memo:"Synthetic private note",
      issuer_name:"Fixture Gym Ltd",issuer_premises:"14 Synthetic Avenue",recorded_on:day,recorded_at:day+"T10:00:00Z",timezone:"UTC"};
    auth.billing.entries.push(receipt,{...receipt,id:randomUUID(),receipt_number:"832",reversal_of:receipt.id,amount_minor:"200"});
    auth.reports.useLedger=true;
    const classDate=new Date(Date.now()+86400000*3).toISOString().slice(0,10);
    const classId=randomUUID();
    const browserTrainer=auth.tenantId("trainer-assignment-a");
    auth.trainerState.ready=true;
    auth.trainerAssignments.push({id:randomUUID(),gym_id:gymA.id,member_id:activeMember.id,trainer_id:browserTrainer,
      assigned_at:fixtureCreatedAt,ended_at:null});
    auth.setBrowserAvailability({gym:gymA.id,trainer:browserTrainer,day:classDate,conflictingStart:classDate+"T13:00"});
    auth.classes.sessions.push({id:classId,gym_id:gymA.id,type_id:randomUUID(),trainer:auth.tenantId("class-trainer"),
      title:"Browser booked class",description:"Synthetic class",instructor:"Fixture Coach",timezone:"Asia/Karachi",
      starts_at:classDate+"T05:00:00Z",ends_at:classDate+"T05:30:00Z",capacity:6,revision:1,cancelled_at:null,
      status:"Scheduled",instructor_available:true,local_start:classDate+"T10:00",editable:false,eligible:true});
    auth.classes.bookings.push({id:randomUUID(),session:classId,actor:auth.tenantId("class-member"),cancelled:false});
    let stage="startup";
    const completedStages=[];
    try {
      await verifySyntheticBrowser({ origin, workspace, invitedPath:[...auth.onboarding.delivery.values()][0],
        attendanceSettingsPath:portal(gymA,"admin")+"/settings",email:tenantEmail("attendance-admin"),password:fixturePassword,
        memberIntakePath:directory(gymA)+"/new",
        operations:{ profile:profile(gymA,activeMember),memberNumber:activeMember.member_number,
          attendance:`${base}/attendance?date=${day}&q=${activeMember.member_number}`,
          attendanceDesk:`${base}/attendance`,checkInMemberId:browserAttendanceMember.id,checkInNumber:browserAttendanceMember.member_number,
          term:`${base}/memberships/${termId}`,trainer:`${base}/trainers/${auth.tenantId("trainer-assignment-a")}`,
          suspendedTerms:`${base}/memberships?plan=${browserPlanId}&status=suspended`,
          memberAttendance:`${portal(gymA,"member")}/attendance?from=${day}&to=${day}`,memberEmail:tenantEmail("dashboard-member"),
          trainerEmail:tenantEmail("trainer-assignment-a"),trainerRoster:`${portal(gymA,"trainer")}/members`,
          trainerMember:assignedMember(gymA,activeMember),
          trainerAvailability:`${portal(gymA,"trainer")}/classes/availability`,availabilityDay:classDate,
          schedule:`${base}/classes?session=${classId}`,newStart:classDate+"T11:00",receipt:`${base}/billing/${receipt.id}`,
          reports:`${base}/reports?from=${day}&to=${day}` },
        onStage:value=>{ if (stage!=="startup") completedStages.push(stage); stage=value; },
        onBrowserErrors:categories=>diagnostics.emit("browser_errors",{categories}) });
      diagnostics.emit("browser_acceptance",{outcome:"pass",stage,completedStages:[...completedStages,stage]});
    } catch (error) {
      diagnostics.emit("browser_acceptance",{outcome:"failed",stage,completedStages});
      throw error;
    }
  }
});
