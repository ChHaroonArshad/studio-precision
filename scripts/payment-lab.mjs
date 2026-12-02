import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";

import { fakeAuth, gymA, portal } from "../tests/auth.integration.test.mjs";

const require = createRequire(import.meta.url);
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
  !/^(?:PG|NEXT_PUBLIC_|SUPABASE_|STUDIO_PAYMENT_|DATABASE_URL$|APP_ORIGIN$|NODE_ENV$)/i.test(name)));
const exec = promisify(execFile);
const run = (program, args) => exec(join(bin, program + (process.platform === "win32" ? ".exe" : "")), args, {
  env, windowsHide: true, timeout: 60000,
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
};
let fixtures;

async function paymentDatabase(user, name, input) {
  assert.ok(Object.hasOwn(rpc, name));
  const keys = rpc[name];
  const client = await fixtures.connect();
  try {
    await client.query("begin; set local role authenticated");
    const claims = { sub: user.id, role: "authenticated", is_anonymous: user.is_anonymous === true };
    await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [user.id, JSON.stringify(claims)]);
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
        email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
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
    auth = await fakeAuth({ paymentDatabase });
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
  const appEnv = { ...env, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", APP_ORIGIN: origin,
    NEXT_PUBLIC_SUPABASE_URL: auth.origin, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_loopback_test",
    STUDIO_PAYMENT_SIMULATOR: "1", STUDIO_PAYMENT_SIMULATOR_ORIGIN: origin,
    STUDIO_PAYMENT_SIMULATOR_SECRET: randomBytes(32).toString("hex"),
    STUDIO_PAYMENT_INGEST_DATABASE_URL: `postgresql://studio_payment_lab_delivery@127.0.0.1:${dbPort}/postgres`,
  };
  app = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(appPort)], {
    cwd: appDir, env: appEnv, stdio: "inherit",
  });
  console.log("Payment lab uses a newly seeded disposable PostgreSQL cluster.");
  for (const role of ["admin", "member"]) console.log(role + " " + origin + portal(gymA, role) + "/billing/online");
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
