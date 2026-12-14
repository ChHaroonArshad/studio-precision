import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile, statfs } from "node:fs/promises";
import { freemem } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { runRecurringEvidenceBatch } from "../../scripts/recurring-simulation-worker.mjs";

const disk = await statfs(".");
assert(disk.bavail * disk.bsize >= 4 * 1024 ** 3 && freemem() >= 3 * 1024 ** 3,
  "A fresh PostgreSQL rehearsal needs the integration capacity floor.");
assert.equal(process.platform, "linux", "Run the container rehearsal on an isolated Linux runner.");

const reviewedWorkerOnly = process.argv.includes("--worker-only");
const image = "postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7";
const container = `studio-recurring-ci-${randomUUID()}`;
const password = randomBytes(24).toString("hex");
const database = "studio_recurring_ci";
const dockerEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:DOCKER_|PG|SUPABASE_|DATABASE_URL|NEXT_PUBLIC_)/i.test(key)));
const docker = (...args) => execFileSync("docker", ["--host", "unix:///var/run/docker.sock", ...args], {
  env: dockerEnv, encoding: "utf8", timeout: 180_000, stdio: ["ignore", "pipe", "ignore"],
}).trim();
const fixture = name => readFile(new URL(name, import.meta.url), "utf8");
const openClients = [];
let startAttempted = false;
let stage = "container startup";

try {
  startAttempted = true;
  docker("run", "--detach", "--name", container, "-p", "127.0.0.1::5432",
    "-e", `POSTGRES_DB=${database}`, "-e", `POSTGRES_PASSWORD=${password}`, image, "-c", "wal_level=logical");
  const address = docker("port", container, "5432/tcp").match(/^127\.0\.0\.1:(\d+)$/);
  assert(address, "Unexpected database port binding.");
  const connection = { host: "127.0.0.1", port: Number(address[1]), database, ssl: false, connectionTimeoutMillis: 1000, statement_timeout: 15_000 };
  async function connect(user, secret) {
    const client = new pg.Client({ ...connection, user, password: secret });
    try { await client.connect(); } catch (error) { await client.end().catch(() => {}); throw error; }
    openClients.push(client);
    return client;
  }
  let db;
  for (let attempt = 0; attempt < 35 && !db; attempt++) {
    try { db = await connect("postgres", password); } catch { await delay(400); }
  }
  assert(db, "Disposable database did not start.");
  assert.equal((await db.query("show server_version_num")).rows[0].server_version_num, "170012");
  assert.deepEqual((await db.query("select current_database() as name,to_regclass('auth.users') as auth")).rows[0], { name: database, auth: null });
  stage = "restricted migration replay";
  await db.query(await fixture("./recurring-rehearsal-bootstrap.sql"));
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  const migrations = (await readdir(dir)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort()
    .filter(name => !reviewedWorkerOnly || name <= "20261210002900_synthetic_recurring_review.sql");
  for (const name of migrations) {
    stage = name;
    await db.query(`begin; set local session authorization studio_migrator;\n${await readFile(new URL(name, dir), "utf8")}\ncommit;`);
  }

  stage = "role, withdrawal and recognition assertions";
  const consent = (await fixture("./synthetic-recurring-consent.sql")).replace(/rollback;\s*$/, "");
  const recognition = reviewedWorkerOnly ? "" : await fixture("./synthetic-recurring-recognition.sql");
  await db.query(consent + "\n" + recognition + "\nrollback;");

  stage = "worker leases across independent sessions";
  const seedEnd = consent.indexOf("set local role authenticated;");
  assert(seedEnd > 0);
  await db.query(consent.slice(0, seedEnd));
  await db.query(`set local role authenticated;
    select pg_temp.recur_actor(1);
    select public.save_synthetic_recurring_consent(pg_temp.recur(10),pg_temp.recur(16),null,'simulation-v1');
    reset role;
    insert into studio_private.synthetic_recurring_periods(gym_id,member_id,consent_id,id,invoice_ref,starts_on,ends_before)
    select c.gym_id,c.member_id,c.id,pg_temp.recur(17),'in_WorkerRehearsal',t.ends_before,(t.ends_before+interval '1 month')::date
    from studio_private.synthetic_recurring_consents c join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(c.gym_id,c.member_id,c.term_id);
    set local role studio_synthetic_recurring_worker;
    select studio_private.enqueue_synthetic_recurring_event(pg_temp.recur(10),pg_temp.recur(11),pg_temp.recur(17),
      'in_WorkerRehearsal','evt_WorkerRehearsal','invoice.payment_failed',repeat('a',64));
    commit;`);
  const workerSecret = randomBytes(24).toString("hex");
  await db.query(`create role recurring_ci_worker login inherit password '${workerSecret}';
    grant studio_synthetic_recurring_worker to recurring_ci_worker with inherit true,set false;`);
  const first = await connect("recurring_ci_worker", workerSecret);
  const second = await connect("recurring_ci_worker", workerSecret);
  await first.query("begin");
  const original = (await first.query("select studio_private.claim_synthetic_recurring_event() as claim")).rows[0].claim;
  assert(original);
  assert.equal((await second.query("select studio_private.claim_synthetic_recurring_event() as claim")).rows[0].claim, null);
  await first.query("commit");
  await first.end();
  openClients.splice(openClients.indexOf(first), 1);

  await db.query("update studio_private.synthetic_recurring_inbox set ready_at=clock_timestamp()-interval '1 second' where event_id=$1", [original.event_id]);
  const fresh = await connect("recurring_ci_worker", workerSecret);
  const outcomes = await Promise.all([runRecurringEvidenceBatch(second, 1), runRecurringEvidenceBatch(fresh, 1)]);
  assert.equal(outcomes.reduce((count, outcome) => count + outcome.processed, 0), 1);
  const { rows: [stored] } = await db.query("select state,attempts,lease_id from studio_private.synthetic_recurring_inbox where event_id=$1", [original.event_id]);
  assert.deepEqual(stored, { state: "processed", attempts: 2, lease_id: null });
  assert.equal((await fresh.query("select studio_private.review_synthetic_recurring_event($1,$2) as result", [original.event_id, original.lease_id])).rows[0].result, "stale");
  console.log(`PostgreSQL 17.12 passed ${migrations.length} restricted migrations, role and withdrawal cases, and two-session lease recovery.`);
} catch (error) {
  console.error(`PostgreSQL rehearsal failed during ${stage}.`, error.code ? `SQL or IO code ${error.code}.` : "");
  process.exitCode = 1;
} finally {
  await Promise.allSettled(openClients.map(client => client.end()));
  if (startAttempted) {
    try { docker("rm", "--force", "--volumes", container); }
    catch { console.error("Disposable container cleanup could not be confirmed."); process.exitCode = 1; }
  }
}
