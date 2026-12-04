import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { calendarDateInZone, membershipEndDate } from "../src/lib/memberships/dates.ts";
import { fakeAuth, fixturePassword, gymA, gymB, loopbackEnvironment, portal, suspendedGym, tenantEmail } from "../tests/auth.integration.test.mjs";

const require = createRequire(import.meta.url);
const loopback = "127.0.0.1";
const port = Number(process.env.STUDIO_DEMO_PORT ?? "3067");
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, "Choose a valid STUDIO_DEMO_PORT.");

const probe = createServer().listen(port, loopback);
await once(probe, "listening");
await new Promise(resolve => probe.close(resolve));
const origin = `http://${loopback}:${port}`;
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const scratch = join(root, ".cache");
await mkdir(scratch, { recursive: true });
assert.equal(await realpath(scratch), scratch, "The demo scratch directory must be inside this repository.");
const workspace = await mkdtemp(join(scratch, "auth-integration-demo-"));

function dateOffset(day, days) {
  const value = new Date(day + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function seed(auth) {
  const timezone = "Asia/Karachi";
  const now = new Date().toISOString();
  const today = calendarDateInZone(timezone);
  const firstMember = auth.directoryRows.find(row => row.gym_id === gymA.id && row.status === "active");
  assert.ok(firstMember);
  firstMember.full_name = "Dara James";
  for (const gym of [gymA, gymB]) {
    auth.settingsRows.set(gym.id, {
      gym_id: gym.id, timezone, currency: "USD", opening_hours: Array(7).fill(["07:00", "21:00"]), updated_at: now,
    });
    auth.planRows.push({
      id: randomUUID(), gym_id: gym.id, name: "Studio monthly", description: "Training floor and scheduled classes",
      duration_months: 1, price_minor: 4900, currency: "USD", currency_minor_digits: 2, status: "active", updated_at: now,
    });
  }
  const plans = auth.dashboardContexts.get(tenantEmail("workout-member") + gymA.id);
  plans.context.timezone = timezone;
  const currentStart = dateOffset(today, -4);
  const previousStart = dateOffset(today, -60);
  const history = { id: randomUUID(), previous_id: null, plan_name: "Studio starter", starts_on: previousStart,
    ends_before: membershipEndDate(previousStart, 1), duration_months: 1, price_minor: 3900, currency: "USD", currency_minor_digits: 2 };
  plans.rows.push(history, { ...history, id: randomUUID(), previous_id: history.id, plan_name: "Studio monthly",
    starts_on: currentStart, ends_before: membershipEndDate(currentStart, 1), price_minor: 4900 });
  auth.attendanceState.ready = true;
  auth.reports.useLedger = true;
  auth.retention.mode = "ready";
  auth.attendanceRows.push({ gym_id: gymA.id, member_id: firstMember.id, attendance_date: today, checked_in_at: now, timezone });
  const coach = auth.tenantId("workout-trainer");
  auth.trainerAssignments.push({ id: randomUUID(), gym_id: gymA.id, member_id: firstMember.id, trainer_id: coach, assigned_at: now, ended_at: null });
  const exercise = { id: randomUUID(), gym_id: gymA.id, name: "Box squat", instructions: "Sit back to the bench under control.",
    muscle_group: "Quadriceps", equipment: "Bench", kind: "reps", image_ref: "studio-floor", video_id: null };
  const template = { id: randomUUID(), gym_id: gymA.id, author_id: coach, name: "Foundation strength",
    notes: "Start with five minutes of easy movement.", revision: 1 };
  const item = { position: 1, sets: 2, target: 8, weight_kg: "15", rest_seconds: 45, notes: "Control the lowering phase." };
  auth.workouts.exercises.push(exercise);
  auth.workouts.workout_templates.push(template);
  auth.workouts.workout_template_items.push({ ...item, gym_id: gymA.id, template_id: template.id, exercise_id: exercise.id });
  const workout = { id: randomUUID(), gym_id: gymA.id, member_id: firstMember.id, scheduled_on: today, timezone,
    title: template.name, notes: template.notes, prescription: [{ ...exercise, ...item }], ended_at: null, completed_at: null };
  const completed = { ...workout, id: randomUUID(), title: "First strength session", scheduled_on: dateOffset(today, -2), completed_at: now };
  const upcoming = { ...workout, id: randomUUID(), title: "Next strength session", scheduled_on: dateOffset(today, 4) };
  auth.workouts.workout_assignments.push(workout, completed, upcoming);
  for (const set_number of [1, 2]) {
    auth.workouts.workout_set_logs.push({ gym_id: gymA.id, workout_id: completed.id, position: 1, set_number, performed: 8, weight_kg: "15" });
  }

  const instructor = auth.tenantId("class-trainer");
  const classSlots = [
    { title: "Morning mobility", capacity: 6, offset: 1 },
    { title: "Strength circuit", capacity: 1, offset: 2 },
  ];
  const classIds = [];
  for (const { title, capacity, offset } of classSlots) {
    const typeId = randomUUID();
    const id = randomUUID();
    const starts = dateOffset(today, offset) + "T09:00";
    auth.classes.types.push({ id: typeId, gym_id: gymA.id, title, capacity, description: "A small coached group.",
      duration_minutes: 45, trainer_id: instructor, active: true, revision: 1 });
    auth.classes.sessions.push({ id, gym_id: gymA.id, type_id: typeId, trainer: instructor, title, capacity,
      description: "A small coached group.", instructor: "Avery Class Coach", timezone,
      starts_at: new Date(starts + "+05:00").toISOString(), ends_at: new Date(starts.replace("09:00", "09:45") + "+05:00").toISOString(),
      revision: 1, cancelled_at: null, status: "Scheduled", instructor_available: true, local_start: starts,
      editable: capacity > 1, eligible: true });
    classIds.push(id);
  }
  auth.classes.bookings.push({ id: randomUUID(), session: classIds[1], actor: auth.tenantId("workout-other"), request: randomUUID(), cancelled: false });
  auth.classes.waitlist = { session: classIds[1], user: auth.tenantId("class-member"), entry: null };

  for (const [gym, display_name, primary_color, accent_color] of [
    [gymA, "Aster Studio", "#31493b", "#725729"],
    [gymB, "Birch Studio", "#39465d", "#6a542f"],
  ]) {
    auth.branding.rows.set(gym.id, { revision: 1, display_name, primary_color, accent_color,
      contact_email: null, contact_phone: null, logo: null, tagline: null });
    auth.crm.leads.push({ id: randomUUID(), gym: gym.id, name: `${gym.name} demo enquiry`, source: "website",
      email: null, phone: null, interests: "Small-group mobility", staff_id: null, stage: "new", revision: 1,
      converted_member: null, created_at: now, updated_at: now, note: "Synthetic enquiry for the local walkthrough." });
  }

  const term = auth.billing.term;
  Object.assign(term, { plan_name: "Studio monthly", full_name: "Alex Chen", member_number: "B-100", starts_on: currentStart,
    ends_before: membershipEndDate(currentStart, 1), price_minor: "4900" });
  auth.billing.recognized = true;
  const payment = { ...term, id: randomUUID(), obligation_id: term.id, receipt_number: "1", amount_minor: "1200",
    method: "cash", reference: null, memo: "Practice cash record", reversal_of: null, recorded_on: today, recorded_at: now, timezone };
  auth.billing.entries.push(payment,
    { ...payment, id: randomUUID(), receipt_number: "2", reversal_of: payment.id, memo: "Practice full reversal" },
    { ...payment, id: randomUUID(), receipt_number: "3", amount_minor: "1800", method: "bank_transfer", reference: "DEMO-TRANSFER" });
  for (const gym of [gymA, gymB, suspendedGym]) {
    auth.platform.gyms.push({ ...gym, slug: gym.name.toLowerCase().replaceAll(" ", "-"), updated_at: now,
      onboarding: "complete", memberships: auth.directoryRows.filter(row => row.gym_id === gym.id).length, invitation: null });
  }
  return { firstMember, workout, classIds, payment };
}

let app;
let auth;
const stopApp = () => app?.kill();
try {
  auth = await fakeAuth();
  assert.equal(new URL(auth.origin).hostname, loopback);
  const fixture = seed(auth);
  const env = loopbackEnvironment();
  Object.assign(env, { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", APP_ORIGIN: origin,
    NEXT_PUBLIC_SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_loopback_test",
    STUDIO_PAYMENT_SIMULATOR: "0", STUDIO_EXERCISE_MEDIA: "0" });
  await Promise.all(["src", "public", "package.json", "package-lock.json", "tsconfig.json"].map(name =>
    cp(join(root, name), join(workspace, name), { recursive: true })));
  await cp(join(root, "next.config.ts"), join(workspace, "project-next-config.ts"));
  await writeFile(join(workspace, "next.config.ts"), `import config from "./project-next-config";
export default { ...config, agentRules: false, turbopack: { ...config.turbopack, root: ${JSON.stringify(root)} } };
`);
  const next = require.resolve("next/dist/bin/next");
  const options = { cwd: workspace, env, stdio: "inherit" };
  process.on("SIGINT", stopApp);
  process.on("SIGTERM", stopApp);
  app = spawn(process.execPath, [next, "build"], options);
  assert.equal((await once(app, "exit"))[0], 0, "The isolated demo build failed.");
  app = spawn(process.execPath, [next, "start", "--hostname", loopback, "--port", String(port)], options);
  const stopped = once(app, "exit");
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(origin + "/login", { signal: AbortSignal.timeout(2500) }).catch(() => null);
    if (response?.ok) { await response.body.cancel(); break; }
    assert.ok(attempt < 90 && app.exitCode === null, "The loopback application did not start.");
    await delay(300);
  }
  console.log(`\nSynthetic Studio Precision demo at ${origin}/login. Data resets on exit.`);
  console.log(`Synthetic password for all demo identities: ${fixturePassword}`);
  console.log(`Operator MFA code for this fixture: 123456`);
  console.log(`Invitation code for the reserved fixture recipient: 246810`);
  for (const name of ["platform-operator", "platform-invitee", "gym-admin", "workout-trainer", "workout-member", "class-trainer",
    "class-member", "billing-member", "other-admin", "directory-empty", "dashboard-error", "suspended-admin"]) {
    console.log(`  ${name.padEnd(19)} ${tenantEmail(name)}`);
  }
  console.log(`  Aster member profile: ${origin}${portal(gymA, "admin")}/members/${fixture.firstMember.id}`);
  console.log(`  Current workout: ${origin}${portal(gymA, "member")}/workouts/${fixture.workout.id}`);
  console.log(`  Trainer class roster: ${origin}${portal(gymA, "trainer")}/classes/${fixture.classIds[0]}`);
  console.log(`  Reversed receipt: ${origin}${portal(gymA, "member")}/billing/${fixture.payment.id}\n`);
  const [code] = await stopped;
  process.exitCode = code ?? 0;
} finally {
  process.off("SIGINT", stopApp);
  process.off("SIGTERM", stopApp);
  if (app?.exitCode === null && app.signalCode === null && app.kill()) await once(app, "exit");
  if (auth) {
    auth.server.closeAllConnections();
    await new Promise(resolve => auth.server.close(resolve));
  }
  if (dirname(await realpath(workspace)) === scratch) {
    await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
