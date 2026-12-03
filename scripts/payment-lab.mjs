import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";

import { fakeAuth, gymA, gymB, portal } from "../tests/auth.integration.test.mjs";
import { runCommunicationBatch } from "./lib/communication-simulator.mjs";
import { seedNutritionFoods } from "./lib/nutrition-fixtures.mjs";
import { seedRetentionFixtures } from "./lib/retention-fixtures.mjs";

const require = createRequire(import.meta.url);
const communications = process.argv.includes("--communications");
const nutrition = process.argv.includes("--nutrition");
const mediaPreview = process.argv.includes("--exercise-media-preview");
const nativeClasses = process.argv.includes("--class-waitlist");
const retention = process.argv.includes("--retention");
const branding = process.argv.includes("--branding");
const brandingProduction = branding && process.argv.includes("--production");
const crm = process.argv.includes("--crm") || retention || branding;
const syntheticExerciseId = "1686c72d-aa0d-40ef-9a0a-b1fe3f59ea77";
const bin = process.env.STUDIO_TEST_POSTGRES_BIN;
assert.ok(bin, "Set STUDIO_TEST_POSTGRES_BIN to a local PostgreSQL 17+ bin directory.");
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const cache = join(root, ".cache");
await mkdir(cache, { recursive: true });
assert.equal(await realpath(cache), cache);
const lab = await mkdtemp(join(cache, "auth-integration-payment-lab-"));
const appDir = join(lab, "app");
const databaseDir = join(lab, "db");
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(?:PG|NEXT_PUBLIC_|SUPABASE_|STUDIO_PAYMENT_|STUDIO_EXERCISE_MEDIA|DATABASE_URL$|APP_ORIGIN$|NODE_ENV$)/i.test(name)));
const exec = promisify(execFile);
const run = (program, args) => exec(join(bin, program + (process.platform === "win32" ? ".exe" : "")), args, {
  env, windowsHide: true, timeout: program === "initdb" ? 120000 : 60000,
});

async function freePort() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

const rpc = {
  read_online_payments: ["gym", "selected", "search", "start_on", "end_on", "page_offset"],
  start_checkout: ["gym", "term", "request"],
  request_online_refund: ["gym", "attempt"],
  simulator_payment_details: ["gym", "attempt", "refund"],
  set_online_preference: ["gym", "enabled"],
  billing_workspace: ["p_gym", "p_view", "p_search", "p_from", "p_to", "p_offset"],
  payment_receipt: ["p_gym", "p_entry"],
  recognize_billing_obligation: ["p_gym", "p_term"],
  record_manual_payment: ["p_gym", "p_term", "p_request", "p_amount", "p_method", "p_reference", "p_memo", "p_reversal"],
  communication_inbox: ["p_gym", "p_role", "p_offset"],
  communication_admin: ["p_gym", "p_offset", "p_failed"],
  communication_mark: ["p_gym", "p_role", "p_event"],
  communication_preference: ["p_gym", "p_channel", "p_category", "p_enabled"],
  communication_save_rules: ["p_gym", "p_days", "p_minutes", "p_billing", "p_start", "p_end"],
  communication_resend: ["p_gym", "p_delivery"],
  nutrition_board: ["p_gym", "p_role", "p_view", "p_query", "p_archived", "p_offset", "p_plan", "p_version", "p_member", "p_day"],
  nutrition_write: ["p_gym", "p_role", "p_request", "p_kind", "p"],
  member_progress_board: ["p_gym", "p_role", "p_member", "p_offset"],
  member_progress_write: ["p_gym", "p_request", "p_kind", "p"],
  exercise_media_listing: ["p_gym", "p_role", "p_exercise"],
  class_board: ["p_gym","p_view","p_offset"],
  class_roster: ["p_gym","p_session"],
  change_class_booking: ["p_gym","p_session","p_revision","p_request","p_cancel"],
  class_waitlist_board: ["p_gym","p_sessions","p_roster"],
  class_waitlist_action: ["p_gym","p_session","p_revision","p_entry","p_request","p_action"],
  crm_board: ["p_gym","p_view","p_lead","p_search","p_stage","p_offset"],
  crm_write: ["p_gym","p_lead","p_revision","p_request","p_kind","p"],
  retention_board: ["p_gym","p_view","p_signal","p_search","p_offset"],
  save_gym_branding: ["p_gym","p_revision","p_reset","p_brand"],
};
let fixtures;

async function paymentDatabase(user, name, input) {
  assert.ok(name === "gym_branding" || Object.hasOwn(rpc, name));
  const keys = rpc[name];
  const client = await fixtures.connect();
  try {
    await client.query("begin; set local role authenticated");
    const claims = { sub: user.id, role: "authenticated", is_anonymous: user.is_anonymous === true };
    await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [user.id, JSON.stringify(claims)]);
    if (name === "gym_branding") {
      const result = await client.query(`select display_name,tagline,logo,primary_color,accent_color,contact_email,contact_phone,revision
        from public.gym_branding where gym_id=$1`, [input.gym]);
      await client.query("commit");
      return result.rows;
    }
    const result = await client.query(`select public.${name}(${keys.map((_, index) => "$" + (index + 1)).join(",")}) as value`,
      keys.map(key => input[key] ?? null));
    await client.query("commit");
    return result.rows[0].value;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

const ctl = ["-D", databaseDir, "-w", "-t", "30"];
let started = false;
let auth;
let app;
let stop;
const done = new Promise(resolve => { stop = resolve; });
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  const dbPort = await freePort();
  await run("initdb", ["-D", databaseDir, "-U", "studio_test", "--auth=trust", "--encoding=UTF8", "--no-locale", "--no-sync"]);
  await run("pg_ctl", [...ctl, "-l", join(lab, "postgres.log"), "-o", `-h 127.0.0.1 -p ${dbPort}`, "start"]);
  started = true;
  fixtures = new pg.Pool({ host: "127.0.0.1", port: dbPort, user: "studio_test", database: "postgres", max: 2, ssl: false });
  const db = await fixtures.connect();
  try {
    await db.query(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key,email text,is_anonymous boolean not null default false,
        email_confirmed_at timestamptz,phone text,phone_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
      create table auth.mfa_factors(user_id uuid,status text,factor_type text);
      create function auth.uid() returns uuid language sql stable set search_path='' as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated,service_role;
      grant execute on function auth.uid() to anon,authenticated,service_role;
    `);
    const migrations = join(root, "supabase", "migrations");
    for (const name of (await readdir(migrations)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort()) {
      await db.query(await readFile(join(migrations, name), "utf8"));
    }
    auth = await fakeAuth({ paymentDatabase, nativeClasses });
    const admin = auth.tenantId("billing-admin");
    const member = auth.tenantId("billing-member");
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values
      ($1,'billing-admin@example.test',now()),($2,'billing-member@example.test',now())`, [admin, member]);
    await db.query(`insert into public.gyms(id,name,slug,status) values($1,$2,'payment-lab','active')`, [gymA.id, gymA.name]);
    await db.query(`insert into public.gym_members(gym_id,user_id,role,status) values
      ($1,$2,'gym_admin','active'),($1,$3,'member','active')`, [gymA.id, admin, member]);
    await db.query(`insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
      values($1,'Asia/Karachi','PKR','[null,null,null,null,null,null,null]')`, [gymA.id]);
    const customer = (await db.query(`insert into public.members(gym_id,user_id,member_number,full_name)
      values($1,$2,'QA-ONLINE','Synthetic Checkout Member') returning id`, [gymA.id, member])).rows[0].id;
    const plan = (await db.query(`insert into public.membership_plans(gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
      values($1,'Studio Monthly',1,200000,'PKR',2) returning id`, [gymA.id])).rows[0].id;
    const term = (await db.query(`insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
      values($1,$2,$3,(now() at time zone 'Asia/Karachi')::date,'Studio Monthly',1,200000,'PKR',2) returning id`,
      [gymA.id, customer, plan])).rows[0].id;
    await db.query(`insert into studio_private.billing_obligations(gym_id,member_id,term_id,recognized_on,recognized_by,source)
      values($1,$2,$3,(now() at time zone 'Asia/Karachi')::date,$4,'admin_confirmation')`, [gymA.id, customer, term, admin]);
    await db.query(`insert into studio_private.payment_connections(gym_id,provider,merchant_ref,status)
      values($1,'simulator','synthetic-local-merchant','sandbox')`, [gymA.id]);
    await db.query(`create role studio_payment_lab_delivery login inherit nocreatedb nocreaterole;
      grant studio_online_ingest to studio_payment_lab_delivery with inherit true,set false;`);
    if (communications || nutrition || mediaPreview || nativeClasses || crm) {
      const trainer = auth.tenantId("trainer");
      await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'trainer@example.test',now())", [trainer]);
      await db.query("insert into public.gym_members(gym_id,user_id,role,status) values($1,$2,'trainer','active')", [gymA.id, trainer]);
      await db.query("insert into public.trainer_assignments(gym_id,member_id,trainer_id) values($1,$2,$3)", [gymA.id, customer, trainer]);
    }
    if (crm) {
      const trainer = auth.tenantId("trainer");
      const other = auth.tenantId("other-admin");
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'other-admin@example.test',now());`, [other]);
      await db.query(`insert into public.gyms(id,name,slug,status) values($1,$2,'crm-lab-other','active')`,[gymB.id,gymB.name]);
      await db.query(`insert into public.gym_members(gym_id,user_id,role,status) values($1,$2,'gym_admin','active')`,[gymB.id,other]);
      await db.query(`insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
        values($1,'UTC','USD','[null,null,null,null,null,null,null]')`,[gymB.id]);
      await db.query(`insert into public.profiles(id,full_name) values($1,'Synthetic Admin'),($2,'Synthetic Trainer'),($3,'Synthetic Other Admin')`,[admin,trainer,other]);
      await db.query(`insert into public.members(gym_id,member_number,full_name) values($1,'CRM-OTHER','Synthetic Other Member')`,[gymB.id]);
      for (const [gym, user, name] of [[gymA.id,admin,"Synthetic local enquiry"],[gymB.id,other,"Synthetic foreign enquiry"]]) {
        const value = await paymentDatabase({id:user},"crm_write",{p_gym:gym,p_kind:"lead_create",
          p_request:randomUUID(),p:{name,source:"walk_in",note:"Synthetic CRM preview"}});
        assert.equal(value.status,"saved");
      }
    }
    if (retention) await seedRetentionFixtures(db,{ gym:gymA.id, admin, trainer:auth.tenantId("trainer"), customer, plan });
    if (branding) {
      const otherAdmin = auth.tenantId("other-admin");
      const otherMember = auth.tenantId("branding-member-b");
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'branding-member-b@example.test',now());`, [otherMember]);
      await db.query(`insert into public.gym_members(gym_id,user_id,role,status) values($1,$2,'member','active');`, [gymB.id, otherMember]);
      for (const [gym, user, display_name, tagline, logo, primary_color, accent_color] of [
        [gymA.id, admin, "Aster Training Club", "Strength in the details", "summit", "#702A49", "#75582E"],
        [gymB.id, otherAdmin, "Birch Movement Studio", "Find your rhythm", "orbit", "#234737", "#354466"],
      ]) {
        assert.equal(await paymentDatabase({ id: user }, "save_gym_branding", { p_gym: gym, p_revision: 0, p_reset: false,
          p_brand: { display_name, tagline, logo, primary_color, accent_color, contact_email: "desk@example.test" } }), 1);
      }
    }
    if (nutrition) await seedNutritionFoods(paymentDatabase, gymA.id, admin);
    if (nativeClasses) {
      const trainer = auth.tenantId("trainer");
      const waiter = auth.tenantId("class-member");
      await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'class-member@example.test',now())", [waiter]);
      await db.query("insert into public.gym_members(gym_id,user_id,role,status) values($1,$2,'member','active')", [gymA.id, waiter]);
      const waitingMember = (await db.query(`insert into public.members(gym_id,user_id,member_number,full_name)
        values($1,$2,'QA-WAIT','Synthetic Waitlist Member') returning id`,[gymA.id,waiter])).rows[0].id;
      await db.query(`insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
        values($1,$2,$3,(now() at time zone 'Asia/Karachi')::date,'Studio Monthly',1,200000,'PKR',2)`,[gymA.id,waitingMember,plan]);
      const kind = (await db.query(`insert into public.class_types(gym_id,trainer_id,title,description,duration_minutes,capacity)
        values($1,$2,'Synthetic waitlist class','',30,1) returning id`,[gymA.id,trainer])).rows[0].id;
      const session = (await db.query(`insert into public.class_sessions(gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
        values($1,$2,$3,'Studio trainer','Synthetic waitlist class','','Asia/Karachi',now()+interval '1 hour',now()+interval '90 minutes',1) returning id`,
        [gymA.id,kind,trainer])).rows[0].id;
      await db.query("insert into public.class_bookings(gym_id,session_id,member_id,request_id) values($1,$2,$3,gen_random_uuid())",[gymA.id,session,customer]);
    }
    if (mediaPreview) {
      const exercise = await db.query(`insert into public.exercises(id,gym_id,name,instructions,muscle_group,equipment,kind,image_ref)
        values($1,$2,'Synthetic studio squat','Keep a steady pace during the movement.','Quadriceps','None','reps','studio-floor')
        returning id,gym_id,name,instructions,muscle_group,equipment,kind,image_ref,video_id`, [syntheticExerciseId, gymA.id]);
      auth.workouts.exercises.push(exercise.rows[0]);
    }
    if (communications) {
      const trainer = auth.tenantId("trainer");
      await db.query("update auth.users set phone='+12025550123',phone_confirmed_at=now() where id=$1", [member]);
      await db.query("insert into studio_private.communication_rules(gym_id,billing_reminders,quiet_start,quiet_end) values($1,true,'00:00','00:00')", [gymA.id]);
      await db.query("insert into studio_private.communication_channels select $1,x,true from unnest(array['email','sms','whatsapp']) x", [gymA.id]);
      for (const channel of ["email", "sms", "whatsapp"]) {
        await paymentDatabase({ id: member }, "communication_preference", {
          p_gym: gymA.id, p_channel: channel, p_category: "service", p_enabled: true,
        });
      }
      const type = (await db.query(`insert into public.class_types(gym_id,trainer_id,title,description,duration_minutes,capacity)
        values($1,$2,'Mobility studio','',30,8) returning id`, [gymA.id, trainer])).rows[0].id;
      const session = (await db.query(`insert into public.class_sessions(gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
        values($1,$2,$3,'Studio trainer','Mobility studio','','Asia/Karachi',now()+interval '45 minutes',now()+interval '75 minutes',8) returning id`,
        [gymA.id, type, trainer])).rows[0].id;
      await db.query("insert into public.class_bookings(gym_id,session_id,member_id,request_id) values($1,$2,$3,gen_random_uuid())", [gymA.id, session, customer]);
      await db.query(`create role studio_communication_lab_worker login inherit nocreatedb nocreaterole;
        grant studio_communication_worker to studio_communication_lab_worker with inherit true,set false;`);
      const worker = new pg.Pool({ host: "127.0.0.1", port: dbPort, user: "studio_communication_lab_worker",
        database: "postgres", ssl: false, max: 1, connectionTimeoutMillis: 3000 });
      try {
        const counts = await runCommunicationBatch(worker, {
          scenarios: { email: "callback_replay", sms: "rejected", whatsapp: "invalid_template" }, secret: randomBytes(32),
        });
        console.log("Synthetic communications fixture " + JSON.stringify(counts));
      } finally {
        await worker.end();
      }
    }
  } finally {
    db.release();
  }

  const appPort = process.env.STUDIO_PAYMENT_LAB_PORT ? Number(process.env.STUDIO_PAYMENT_LAB_PORT) : await freePort();
  assert.ok(Number.isInteger(appPort) && appPort >= 1024 && appPort <= 65535);
  const origin = "http://127.0.0.1:" + appPort;
  await mkdir(appDir);
  await Promise.all(["src", "public", "package.json", "package-lock.json", "tsconfig.json"].map(name =>
    cp(join(root, name), join(appDir, name), { recursive: true })));
  await cp(join(root, "next.config.ts"), join(appDir, "project-next-config.ts"));
  await writeFile(join(appDir, "next.config.ts"), `import config from "./project-next-config";
export default { ...config, agentRules: false,
  experimental: { ...config.experimental, turbopackFileSystemCacheForDev: false },
  turbopack: { ...config.turbopack, root: ${JSON.stringify(root)} },
};
`);
  const appEnv = { ...env, NODE_ENV: brandingProduction ? "production" : "development", STUDIO_EXERCISE_MEDIA: "0", NEXT_TELEMETRY_DISABLED: "1", APP_ORIGIN: origin,
    NEXT_PUBLIC_SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_loopback_test",
    STUDIO_PAYMENT_SIMULATOR: brandingProduction ? "0" : "1", STUDIO_PAYMENT_SIMULATOR_ORIGIN: origin,
    STUDIO_PAYMENT_SIMULATOR_SECRET: randomBytes(32).toString("hex"),
    STUDIO_PAYMENT_INGEST_DATABASE_URL: `postgresql://studio_payment_lab_delivery@127.0.0.1:${dbPort}/postgres`,
  };
  if (brandingProduction) {
    const build = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "build"], { cwd: appDir, env: appEnv, stdio: "inherit" });
    const [status] = await once(build, "exit");
    assert.equal(status, 0, "The isolated production preview must build successfully.");
  }
  app = spawn(process.execPath, [require.resolve("next/dist/bin/next"), brandingProduction ? "start" : "dev", "--hostname", "127.0.0.1", "--port", String(appPort)], {
    cwd: appDir, env: appEnv, stdio: "inherit",
  });
  console.log("Payment lab uses a newly seeded disposable PostgreSQL cluster.");
  for (const role of ["admin", "member"]) console.log(role + " " + origin + portal(gymA, role) + "/billing/online");
  if (communications) {
    for (const role of ["admin", "trainer", "member"]) console.log(role + " " + origin + portal(gymA, role) + "/notifications");
    console.log("Local communication worker PostgreSQL port " + dbPort);
  }
  if (nutrition) for (const role of ["admin", "trainer", "member"]) console.log(role + " " + origin + portal(gymA, role) + "/nutrition");
  if (nutrition) for (const role of ["trainer", "member"]) console.log(role + " " + origin + portal(gymA, role) + "/progress");
  if (mediaPreview) for (const role of ["admin", "trainer"]) console.log(role + " " + origin + portal(gymA, role) + "/workouts/library/" + syntheticExerciseId);
  if (nativeClasses) for (const role of ["admin", "trainer", "member"]) console.log(role + " " + origin + portal(gymA, role) + "/classes");
  if (crm) console.log("CRM " + origin + portal(gymA, "admin") + "/leads");
  if (retention) console.log("Retention " + origin + portal(gymA, "admin") + "/retention");
  if (branding) {
    for (const gym of [gymA, gymB]) for (const role of ["admin", "member"]) {
      console.log("Branding " + origin + portal(gym, role) + (role === "admin" ? "/settings/branding" : ""));
    }
  }
  await Promise.race([once(app, "exit"), done]);
} finally {
  if (app && app.exitCode === null && app.signalCode === null) {
    const exited = once(app, "exit");
    app.kill();
    await exited;
  }
  if (auth) await new Promise(resolve => auth.server.close(resolve));
  if (fixtures) await fixtures.end();
  if (started) await run("pg_ctl", [...ctl, "-m", "fast", "stop"]);
  assert.equal(dirname(await realpath(lab)), cache);
  await rm(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
