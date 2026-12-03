import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import pg from "pg";

import { reconciledSubscriptionInvoice } from "../src/lib/payments/stripe-subscription-protocol.ts";
import { stripeInvoiceFixture } from "./fixtures/stripe-invoice.mjs";

const exec = promisify(execFile);
const binaries = process.env.STUDIO_TEST_POSTGRES_BIN;
const migrations = new URL("../supabase/migrations/", import.meta.url);
const user = "61900000-0000-4000-8000-000000000001";
const planFirstGym = "61910000-0000-4000-8000-000000000001";
const settingsFirstGym = "61910000-0000-4000-8000-000000000002";
const closed = "[null,null,null,null,null,null,null]";
const currencyFk = /23503:[^\r\n]*membership_plans_gym_currency_fkey/;
const claim = `set local role authenticated;
  set local request.jwt.claim.sub = '${user}';
  set local "request.jwt.claims" = '{"sub":"${user}","role":"authenticated"}';`;

function makePlan(gym, currency) {
  return `insert into public.membership_plans (gym_id,name,duration_months,price_minor,currency,currency_minor_digits,status)
    values ('${gym}','Concurrent plan',1,100,'${currency}',2,'inactive');`;
}

function changeCurrency(gym) {
  return `select public.save_gym_settings('${gym}', 'Currency change', 'UTC', 'USD', '${closed}',
    (select updated_at from public.gym_settings where gym_id='${gym}'));`;
}

test("PostgreSQL serializes pricing, membership, attendance, training, classes, payments, and provisioning", { timeout: 180000 }, async (t) => {
  assert.ok(binaries, "Set STUDIO_TEST_POSTGRES_BIN to the bin directory of a local PostgreSQL 17+ distribution.");
  const isolatedEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
  const program = (name) => join(binaries, name + (process.platform === "win32" ? ".exe" : ""));
  const run = (name, args, extra = {}) => exec(program(name), args, {
    env: { ...isolatedEnv, ...extra }, windowsHide: true, timeout: name === "initdb" ? 120000 : 60000,
  });
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, "studio-plans-race-"));
  const data = join(root, "data");
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const pool = new pg.Pool({ host: "127.0.0.1", port, user: "studio_test", database: "postgres", ssl: false, max: 4,
    connectionTimeoutMillis: 10000 });
  async function textQuery(client, sql) {
    // Preserve PostgreSQL text and null rendering used by the existing assertions.
    const result = await client.query({ text: sql, rowMode: "array", types: { getTypeParser: () => value => value } });
    return [result].flat().flatMap(queryResult => queryResult.rows.map(row => row.join("|"))).join("\n").trim();
  }
  async function query(sql, label = "plan_observer") {
    const client = await pool.connect();
    try {
      await client.query("select set_config('application_name',$1,false),set_config('statement_timeout','25000',false)", [label]);
      return await textQuery(client, sql);
    } catch (error) {
      error.stderr = `${error.code}: ${error.message}`;
      throw error;
    } finally {
      try {
        await client.query("rollback; reset session authorization; reset role; reset all");
        client.release();
      } catch (error) {
        client.release(error);
      }
    }
  }
  const ctl = ["-D", data, "-w", "-t", "25"];
  let started = false;
  try {
    await run("initdb", ["-D", data, "-U", "studio_test", "--auth=trust", "--encoding=UTF8", "--no-locale", "--no-sync"]);
    await run("pg_ctl", [...ctl, "-l", join(root, "server.log"), "-o", `-h 127.0.0.1 -p ${port}`, "start"]);
    started = true;

    await query(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create role phase5b_migrator login createrole bypassrls;
      grant authenticated, anon, service_role to phase5b_migrator with inherit false, set true;
      grant create on database postgres to phase5b_migrator;
      alter schema public owner to phase5b_migrator;
      create schema auth;
      create table auth.users (
        id uuid primary key, email text, is_anonymous boolean not null default false,
        email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz,
        phone text, phone_confirmed_at timestamptz
      );
      create table auth.mfa_factors (user_id uuid not null, status text not null, factor_type text not null);
      create function auth.uid() returns uuid language sql stable set search_path = ''
        as $$select nullif(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      revoke all on function auth.uid() from public;
      grant usage on schema auth to phase5b_migrator, anon, authenticated, service_role;
      grant execute on function auth.uid() to phase5b_migrator, anon, authenticated, service_role;
      grant references (id), insert, select on auth.users to phase5b_migrator;
      grant select on auth.mfa_factors to phase5b_migrator;
    `);
    const files = (await readdir(migrations)).filter((name) => /^\d{14}_.+\.sql$/.test(name)).sort();
    const legacy = n => "62b00000-0000-4000-8000-" + String(n).padStart(12,"0");
    for (const file of files) {
      if (file === "20261202000500_class_lifecycle_and_dst.sql") {
        await query(`
          insert into auth.users(id,email) values
            ('${legacy(1)}','legacy-admin@example.test'),('${legacy(2)}','legacy-coach@example.test'),('${legacy(3)}','legacy-member@example.test');
          insert into public.gyms(id,name,slug,status) values ('${legacy(10)}','Legacy QA','legacy-policy-test','active');
          insert into public.gym_members(gym_id,user_id,role,status) values
            ('${legacy(10)}','${legacy(1)}','gym_admin','active'),('${legacy(10)}','${legacy(2)}','trainer','active'),
            ('${legacy(10)}','${legacy(3)}','member','revoked');
          insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values ('${legacy(10)}','UTC','USD','${closed}');
          insert into public.members(id,gym_id,user_id,member_number,full_name) values
            ('${legacy(13)}','${legacy(10)}','${legacy(3)}','L-13','Legacy fixture');
          insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits) values
            ('${legacy(21)}','${legacy(10)}','Monthly',1,900,'USD',2);
          insert into public.membership_assignments(id,gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
            select id,'${legacy(10)}','${legacy(13)}','${legacy(21)}',previous_id,starts_on,'Monthly',1,900,'USD',2 from
            (values ('${legacy(22)}'::uuid,null::uuid,date '2025-01-01'),
              ('${legacy(23)}'::uuid,'${legacy(22)}'::uuid,date '2025-03-01')) f(id,previous_id,starts_on);
          insert into public.payment_entries(gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,memo,recorded_by,recorded_on,timezone)
            values('${legacy(10)}','${legacy(13)}','${legacy(22)}','${legacy(24)}',1,100,'cash','', '${legacy(1)}',date '2025-01-02','UTC');
          insert into public.class_types(id,gym_id,trainer_id,title,description,duration_minutes,capacity) values
            ('${legacy(30)}','${legacy(10)}','${legacy(2)}','Legacy class','',30,1);
          insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
            values ('${legacy(31)}','${legacy(10)}','${legacy(30)}','${legacy(2)}','Coach','Legacy class','','UTC',now()+interval '1 day',now()+interval '1 day 30 minutes',1);
          insert into public.class_bookings(gym_id,session_id,member_id,request_id)
            values ('${legacy(10)}','${legacy(31)}','${legacy(13)}','${legacy(32)}');
        `);
      }
      const migration = await readFile(new URL(file, migrations), "utf8");
      // Send migration text over the database connection to avoid the Windows subprocess argument limit.
      await query("set session authorization phase5b_migrator;\n" + migration);
      if (file === "20261129000200_membership_plans.sql") {
        assert.equal(await query(`select not has_any_column_privilege(
          'authenticated', 'public.membership_plans', 'SELECT,INSERT,UPDATE'
        );`), "t", "Catalogue access stays closed until the currency lock is installed.");
      }
    }
    assert.equal(await query(`select cancellation_reason from public.class_bookings where session_id='${legacy(31)}';`),"membership_revoked");
    assert.equal(await query(`select o.term_id,o.recognized_on,o.source,count(e.id),sum(e.amount_minor)
      from studio_private.billing_obligations o join public.payment_entries e on (e.gym_id,e.member_id,e.obligation_id)=(o.gym_id,o.member_id,o.term_id)
      where o.gym_id='${legacy(10)}' group by o.term_id,o.recognized_on,o.source;`),`${legacy(22)}|2025-01-02|existing_ledger|1|100`);
    assert.equal(await query(`select count(*) from studio_private.billing_obligations where gym_id='${legacy(10)}';`),"1");
    assert.match(await query("show server_version;"), /^\d+/);
    await query(`
      insert into auth.users values ('${user}', 'concurrency@example.test');
      insert into public.gyms (id,name,slug,status) values
        ('${planFirstGym}','Plan first','plan-first','active'),
        ('${settingsFirstGym}','Settings first','settings-first','active');
      insert into public.gym_members (gym_id,user_id,role,status) values
        ('${planFirstGym}','${user}','gym_admin','active'),
        ('${settingsFirstGym}','${user}','gym_admin','active');
      insert into public.gym_settings (gym_id,timezone,currency,opening_hours) values
        ('${planFirstGym}','UTC','GBP','${closed}'),
        ('${settingsFirstGym}','UTC','GBP','${closed}');
    `);

    async function assertRace(first, second, expectedError, { firstSetup = claim, secondSetup = claim, secondBegin = "begin;" } = {}) {
      const leader = await pool.connect();
      let follower;
      try {
        await leader.query("set application_name='plan_race_first'; set statement_timeout='25s'; begin");
        const output = await textQuery(leader, `${firstSetup}\n${first}`);
        follower = query(`${secondBegin} ${secondSetup} ${second} commit;`, "plan_race_second")
          .then((stdout) => ({ stdout }), (error) => ({ error }));
        const deadline = Date.now() + 12000;
        let blocked = false;
        while (!blocked && Date.now() < deadline) {
          blocked = await query(`select exists (
            select from pg_stat_activity first, pg_stat_activity second
            where first.application_name='plan_race_first' and second.application_name='plan_race_second'
              and first.pid = any(pg_blocking_pids(second.pid))
          );`) === "t";
          if (!blocked) await delay(75);
        }
        assert.ok(blocked, "The competing statement must actually wait for the first transaction.");
        await leader.query("commit");
        const result = await follower;
        if (expectedError) assert.match(result.error?.stderr ?? "", expectedError);
        else assert.ifError(result.error);
        return { leader: output, follower: result.stdout };
      } finally {
        try {
          await leader.query("rollback; reset session authorization; reset role; reset all");
          leader.release();
        } catch (error) {
          leader.release(error);
        }
        if (follower) await follower;
      }
    }

    await t.test("first plan and currency change in both orders", async () => {
      await assertRace(makePlan(planFirstGym, "GBP"), changeCurrency(planFirstGym), currencyFk);
      assert.equal(await query(`select g.name, s.currency, p.currency from public.gyms g
        join public.gym_settings s on s.gym_id = g.id join public.membership_plans p on p.gym_id = g.id
        where g.id = '${planFirstGym}';`), "Plan first|GBP|GBP");

      await assertRace(changeCurrency(settingsFirstGym), makePlan(settingsFirstGym, "GBP"), currencyFk);
      assert.equal(await query(`select s.currency, (select count(*) from public.membership_plans p where p.gym_id=s.gym_id)
        from public.gym_settings s where s.gym_id='${settingsFirstGym}';`), "USD|0");
      await query(`begin; ${claim} ${makePlan(settingsFirstGym, "USD")} commit;`);
    });

    await t.test("concurrent first assignments and renewals cannot fork a timeline", async () => {
      const member = "61920000-0000-4000-8000-000000000001";
      await query(`insert into public.members (id,gym_id,member_number,full_name) values
        ('${member}','${planFirstGym}','RACE-001','Concurrency Member');
        update public.membership_plans set status='active' where gym_id='${planFirstGym}';`);
      const plan = await query(`select id from public.membership_plans where gym_id='${planFirstGym}';`);
      const append = (date, previous = null) => `select public.append_membership_assignment(
        '${planFirstGym}', '${member}', '${plan}', '${date}', ${previous ? "'" + previous + "'" : "null"});`;
      const competingSuccessor = /23505:[^\r\n]*membership_assignment_one_successor/;
      await assertRace(append("2024-01-31"), append("2024-07-01"), competingSuccessor);
      const initial = await query(`select id from public.membership_assignments where member_id='${member}';`);
      await assertRace(append("2024-02-29", initial), append("2024-09-01", initial), competingSuccessor);
      const periods = await query(`select starts_on, ends_before from public.membership_assignments where member_id='${member}' order by starts_on;`);
      assert.deepEqual(periods.split(/\r?\n/), ["2024-01-31|2024-02-29", "2024-02-29|2024-03-29"]);
    });

    await t.test("concurrent attendance requests persist one visit and the follower reports a duplicate", async () => {
      const member = "61920000-0000-4000-8000-000000000002";
      await query(`insert into public.members (id,gym_id,member_number,full_name) values
        ('${member}','${planFirstGym}','RACE-002','Attendance Race Member');`);
      const checkIn = `select public.record_attendance('${planFirstGym}','${member}',
        (statement_timestamp() at time zone 'UTC')::date);`;
      const result = await assertRace(checkIn, checkIn);
      assert.match(result.leader, /^recorded$/m);
      assert.equal(result.follower, "already_checked_in");
      assert.equal(await query(`select count(*) from public.attendance where member_id='${member}';`), "1");
    });

    await t.test("competing trainer assignments, reassignments, and end requests preserve a single primary", async () => {
      const member = "61920000-0000-4000-8000-000000000003";
      const trainers = [2, 3, 4].map(n => `61900000-0000-4000-8000-00000000000${n}`);
      await query(`insert into public.members (id,gym_id,member_number,full_name) values
        ('${member}','${planFirstGym}','RACE-003','Training Race Member');
        insert into auth.users (id,email) values ${trainers.map((id, index) => `('${id}','trainer-race-${index}@example.test')`).join(",")};
        insert into public.gym_members (gym_id,user_id,role,status) values
          ${trainers.map(id => `('${planFirstGym}','${id}','trainer','active')`).join(",")};`);
      const assign = (trainer, expected) => `select public.change_trainer_assignment('${planFirstGym}', '${member}',
        ${trainer ? `'${trainer}'` : "null"}, ${expected ? `'${expected}'` : "null"});`;
      const current = () => query(`select id from public.trainer_assignments where member_id='${member}' and ended_at is null;`);
      const first = await assertRace(assign(trainers[0]), assign(trainers[1]));
      assert.match(first.leader, /^assigned$/m);
      assert.equal(first.follower, "conflict");
      const original = await current();
      const replacement = await assertRace(assign(trainers[1], original), assign(trainers[2], original));
      assert.match(replacement.leader, /^assigned$/m);
      assert.equal(replacement.follower, "conflict");
      const latest = await current();
      assert.notEqual(latest, original);
      const end = await assertRace(assign(null, latest), assign(trainers[2], latest));
      assert.match(end.leader, /^ended$/m);
      assert.equal(end.follower, "conflict");
      assert.equal(await current(), "");
      assert.equal(await query(`select count(*), bool_and(ended_at is not null) from public.trainer_assignments where member_id='${member}';`), "2|t");
      assert.equal(await query(`select before.ended_at = after.assigned_at from public.trainer_assignments before,
        public.trainer_assignments after where before.id='${original}' and after.id='${latest}';`), "t");
    });

    await t.test("trainer revocation and member archival serialize with assignment writes and cannot reopen a link", async () => {
      const member = "61920000-0000-4000-8000-000000000004";
      const trainer = "61900000-0000-4000-8000-000000000005";
      const gym = planFirstGym;
      await query(`insert into auth.users (id,email) values ('${trainer}','trainer-lifecycle@example.test');
        insert into public.gym_members (gym_id,user_id,role,status) values ('${gym}','${trainer}','trainer','active');
        insert into public.members (id,gym_id,member_number,full_name) values ('${member}','${gym}','RACE-004','Lifecycle Race Member');`);
      const assign = `select public.change_trainer_assignment('${gym}','${member}','${trainer}',null);`;
      const changeTrainer = status => `update public.gym_members set status='${status}' where gym_id='${gym}' and user_id='${trainer}';`;
      const changeMember = status => `update public.members set status='${status}' where gym_id='${gym}' and id='${member}';`;
      const counts = () => query(`select count(*), count(ended_at) from public.trainer_assignments where member_id='${member}';`);

      const revoke = await assertRace(assign, changeTrainer('revoked'), undefined, { secondSetup: '' });
      assert.match(revoke.leader, /^assigned$/m);
      assert.equal(await counts(), '1|1');
      await query(changeTrainer('active'));
      assert.equal(await counts(), '1|1');

      // The follower establishes its snapshot while the leader's assignment is uncommitted.
      // A plain mutex would let the follower miss the new row under repeatable read.
      const archive = await assertRace(assign, changeMember('archived'), /40001:/, {
        secondBegin: 'begin isolation level repeatable read;',
        secondSetup: `select count(*) from public.trainer_assignments where member_id='${member}';`,
      });
      assert.match(archive.leader, /^assigned$/m);
      assert.equal(await counts(), '2|1');
      await query(changeMember('archived'));
      assert.equal(await counts(), '2|2');
      await query(changeMember('active'));
      const archiveFirst = await assertRace(changeMember('archived'), assign, undefined, { firstSetup: '' });
      assert.equal(archiveFirst.follower, 'not_eligible');
      assert.equal(await counts(), '2|2');
    });

    await t.test("competing workouts, set logs, and completion preserve one immutable result", async () => {
      const gym = planFirstGym;
      const member = "61920000-0000-4000-8000-000000000005";
      const customer = "61900000-0000-4000-8000-000000000006";
      const trainer = "61900000-0000-4000-8000-000000000002";
      const exercise = "61930000-0000-4000-8000-000000000001";
      const template = "61940000-0000-4000-8000-000000000001";
      const request = "61950000-0000-4000-8000-000000000001";
      const identity = id => claim.replaceAll(user,id);
      const trainerSetup = { firstSetup:identity(trainer),secondSetup:identity(trainer) };
      const memberSetup = { firstSetup:identity(customer),secondSetup:identity(customer) };
      await query(`insert into auth.users (id,email) values ('${customer}','workout-race@example.test');
        insert into public.gym_members (gym_id,user_id,role,status) values ('${gym}','${customer}','member','active');
        insert into public.members (id,gym_id,user_id,member_number,full_name) values ('${member}','${gym}','${customer}','RACE-005','Workout Race Member');
        insert into public.trainer_assignments (gym_id,member_id,trainer_id) values ('${gym}','${member}','${trainer}');
        insert into public.exercises (id,gym_id,name,instructions,muscle_group,equipment,kind)
          values ('${exercise}','${gym}','Race exercise','Hold the position','Core','Mat','timed');
        insert into public.workout_templates (id,gym_id,author_id,name,notes) values ('${template}','${gym}','${trainer}','Race workout','');
        insert into public.workout_template_items (gym_id,template_id,position,exercise_id,sets,target,rest_seconds,notes)
          values ('${gym}','${template}',1,'${exercise}',1,30,30,'');`);
      const schedule = (key,days=0,replaces=null) => `select public.schedule_workout('${gym}','${member}','${template}',1,
        (now() at time zone 'UTC')::date + ${days},${replaces ? `'${replaces}'` : 'null'},'${key}');`;
      const duplicate = await assertRace(schedule(request),schedule(request),undefined,trainerSetup);
      assert.match(duplicate.leader,/^scheduled$/m);
      assert.equal(duplicate.follower,"unchanged");
      const id = await query(`select id from public.workout_assignments where request_id='${request}';`);
      const log = `select public.log_workout('${gym}','${id}',1,1,29,12.50,false);`;
      const recorded = await assertRace(log,log,undefined,memberSetup);
      assert.match(recorded.leader,/^logged$/m);
      assert.equal(recorded.follower,"unchanged");
      const complete = `select public.log_workout('${gym}','${id}',null,null,null,null,true);`;
      const completed = await assertRace(complete,complete,undefined,memberSetup);
      assert.match(completed.leader,/^completed$/m);
      assert.equal(completed.follower,"unchanged");
      assert.equal(await query(`select count(*),min(performed) from public.workout_set_logs where workout_id='${id}';`),"1|29");

      const key = n => request.slice(0,-1) + n;
      await assertRace(schedule(key(2),1),schedule(key(3),1),/23505:.*workouts_one_open_day/,trainerSetup);
      const current = await query(`select id from public.workout_assignments where request_id='${key(2)}';`);
      const replacement = await assertRace(schedule(key(3),1,current),schedule(key(4),2,current),undefined,trainerSetup);
      assert.match(replacement.leader,/^scheduled$/m);
      assert.equal(replacement.follower,"conflict");
      assert.equal(await query(`select count(*),count(completed_at),count(ended_at) from public.workout_assignments where member_id='${member}';`),"3|1|1");
    });

    await t.test("two eligible members cannot take the same last seat", async () => {
      const gym=planFirstGym;
      const trainer="61900000-0000-4000-8000-000000000002";
      const people=[7,8].map(n=>`61900000-0000-4000-8000-00000000000${n}`);
      const members=[7,8].map(n=>`61920000-0000-4000-8000-00000000000${n}`);
      const type="61960000-0000-4000-8000-000000000001";
      const session="61970000-0000-4000-8000-000000000001";
      const plan="61980000-0000-4000-8000-000000000001";
      await query(`
        insert into auth.users(id,email) values ${people.map((id,i)=>`('${id}','race-booking-${i}@example.test')`).join(",")};
        insert into public.gym_members(gym_id,user_id,role,status) values ${people.map(id=>`('${gym}','${id}','member','active')`).join(",")};
        insert into public.members(id,gym_id,user_id,member_number,full_name) values
          ${members.map((id,i)=>`('${id}','${gym}','${people[i]}','CLASS-${i}','Class race member ${i}')`).join(",")};
        insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
          select '${plan}',gym_id,'Class race eligibility',1,100,currency,2 from public.gym_settings where gym_id='${gym}';
        insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
          select '${gym}',audience.id,'${plan}',current_date,'Class race eligibility',1,100,p.currency,2
          from (values ('${members[0]}'::uuid),('${members[1]}'::uuid)) as audience(id), public.membership_plans p where p.id='${plan}';
        insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id)
          values ('${type}','${gym}','Last seat race','',30,1,'${trainer}');
        insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
          values ('${session}','${gym}','${type}','${trainer}','Coach','Last seat race','','UTC',now()+interval '1 day',now()+interval '1 day 30 minutes',1);`);
      const identity=id=>claim.replaceAll(user,id);
      const book=n=>`select public.change_class_booking('${gym}','${session}',1,'61990000-0000-4000-8000-00000000000${n}',null);`;
      const result=await assertRace(book(1),book(2),undefined,{firstSetup:identity(people[0]),secondSetup:identity(people[1])});
      assert.match(result.leader,/^booked$/m);
      assert.equal(result.follower,"full");
      assert.equal(await query(`select count(*) from public.class_bookings where session_id='${session}' and cancelled_at is null;`),"1");

      const next = "61970000-0000-4000-8000-000000000002";
      await query(`insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
        select '${next}',gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at+interval '2 hours',ends_at+interval '2 hours',capacity
        from public.class_sessions where id='${session}';`);
      const bookNext = `select public.change_class_booking('${gym}','${next}',1,'61990000-0000-4000-8000-000000000003',null);`;
      const revoke = `update public.gym_members set status='revoked' where gym_id='${gym}' and user_id='${people[0]}';`;
      const released = await assertRace(bookNext,revoke,undefined,{firstSetup:identity(people[0]),secondSetup:""});
      assert.match(released.leader,/^booked$/m);
      assert.equal(await query(`select cancellation_reason from public.class_bookings where session_id='${next}';`),"membership_revoked");
      assert.equal(await query(`begin; ${identity(people[1])} ${bookNext} commit;`),"booked");
      await query(`update public.gym_members set status='active' where gym_id='${gym}' and user_id='${people[0]}';`);
      assert.equal(await query(`select count(*) filter(where cancelled_at is null),count(*) from public.class_bookings where session_id='${next}';`),"1|2");
    });

    await t.test("a cancellation reserves the last seat for the waitlist and competing accepts cannot double-book", async () => {
      const gym = planFirstGym;
      const session = "61970000-0000-4000-8000-000000000003";
      const incumbent = "61900000-0000-4000-8000-000000000007";
      const waiter = "61900000-0000-4000-8000-000000000008";
      const acting = id => claim.replaceAll(user, id);
      await query(`insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
        select '${session}',gym_id,type_id,trainer_id,instructor,title,description,timezone,
          starts_at+interval '4 hours',ends_at+interval '4 hours',capacity
        from public.class_sessions where id='61970000-0000-4000-8000-000000000001';`);
      const book = `select public.change_class_booking('${gym}','${session}',1,'${randomUUID()}',null);`;
      assert.equal(await query(`begin; ${acting(incumbent)} ${book} commit;`), "booked");
      const initial = await query(`select id from public.class_bookings where session_id='${session}' and cancelled_at is null;`);
      const join = `select public.class_waitlist_action('${gym}','${session}',1,null,'${randomUUID()}','join');`;
      assert.equal(await query(`begin; ${acting(waiter)} ${join} commit;`), "waiting");
      const release = `select public.change_class_booking('${gym}','${session}',1,null,'${initial}');`;
      const direct = `select public.change_class_booking('${gym}','${session}',1,'${randomUUID()}',null);`;
      const result = await assertRace(release, direct, null, { firstSetup: acting(incumbent), secondSetup: acting(waiter) });
      assert.equal(result.leader,"booking_cancelled");
      assert.equal(result.follower,"waitlist_offer");
      const offer = await query(`select id from studio_private.class_waitlist where session_id='${session}' and state='offered';`);
      assert.match(offer,/^[a-f0-9-]{36}$/);
      const accept = `select public.class_waitlist_action('${gym}','${session}',1,'${offer}','${randomUUID()}','accept');`;
      const accepted = await assertRace(accept, accept, null, { firstSetup: acting(waiter), secondSetup: acting(waiter) });
      assert.equal(accepted.leader,"booked");
      assert.equal(accepted.follower,"booked");
      assert.equal(await query(`select count(*) from public.class_bookings where session_id='${session}' and cancelled_at is null;`), "1");
      assert.equal(await query(`select count(*) from studio_private.communication_events
        where kind='class_waitlist_offer' and source_id='${offer}';`), "1");
    });

    await t.test("racing offline payments cannot exceed the membership price", async () => {
      const gym=planFirstGym;
      const member="61920000-0000-4000-8000-000000000007";
      const term=await query(`select id from public.membership_assignments where gym_id='${gym}' and member_id='${member}';`);
      assert.match(term,/^[0-9a-f-]{36}$/);
      const recognize = `select public.recognize_billing_obligation('${gym}','${term}');`;
      const confirmed = await assertRace(recognize,recognize);
      assert.match(confirmed.leader,/^recognized$/m);
      assert.equal(confirmed.follower,"already_recognized");
      assert.equal(await query(`select count(*) from public.payment_entries where gym_id='${gym}' and obligation_id='${term}';`),"0");
      const payment=n=>`select public.record_manual_payment('${gym}','${term}','619a0000-0000-4000-8000-00000000000${n}',70,'cash',null,'',null);`;
      const result=await assertRace(payment(1),payment(2));
      assert.match(result.leader,/^recorded$/m);
      assert.equal(result.follower,"overpayment");
      assert.equal(await query(`select count(*),sum(amount_minor) from public.payment_entries where gym_id='${gym}' and obligation_id='${term}';`),"1|70");
      assert.equal(await query(`begin; ${claim} ${payment(1)} commit;`),"unchanged");
    });

    await t.test("competing online checkouts, settlements, and full refunds each produce one record", async () => {
      const gym = planFirstGym;
      const member = "61920000-0000-4000-8000-000000000007";
      const memberAuth = "61900000-0000-4000-8000-000000000007";
      const term = await query(`select id from public.membership_assignments where gym_id='${gym}' and member_id='${member}';`);
      const currency = await query(`select currency from public.membership_assignments where id='${term}';`);
      assert.match(term, /^[0-9a-f-]{36}$/);
      assert.match(currency, /^[A-Z]{3}$/);
      await query(`insert into studio_private.payment_connections(gym_id,provider,merchant_ref,status)
        values('${gym}','simulator','qa-race-merchant','sandbox');`);
      const checkout = n => `select public.start_checkout('${gym}','${term}','619a1000-0000-4000-8000-00000000000${n}');`;
      const session = claim.replaceAll(user, memberAuth);
      const started = await assertRace(checkout(1), checkout(2), undefined, { firstSetup: session, secondSetup: session });
      const id = started.follower;
      assert.match(id, /^[0-9a-f-]{36}$/);
      assert.ok(started.leader.split(/\s+/).includes(id));
      assert.equal(await query(`select count(*) from studio_private.checkout_attempts where gym_id='${gym}' and term_id='${term}';`), "1");
      const event = (kind, key) => `select studio_private.apply_payment_event('simulator','qa-race-merchant','${id}','${key}','${kind}',30,'${currency}');`;
      const restricted = { firstSetup: "set local role studio_online_ingest;", secondSetup: "set local role studio_online_ingest;" };
      const settled = await assertRace(event("settled", "settled-a"), event("settled", "settled-b"), undefined, restricted);
      assert.match(settled.leader, /^settled$/m);
      assert.equal(settled.follower, "ignored");
      const refund = `select public.request_online_refund('${gym}','${id}');`;
      const requested = await assertRace(refund, refund);
      assert.match(requested.leader, /^t$/m);
      assert.equal(requested.follower, "t");
      const refunded = await assertRace(event("refunded", "refund-a"), event("refunded", "refund-b"), undefined, restricted);
      assert.match(refunded.leader, /^refunded$/m);
      assert.equal(refunded.follower, "ignored");
      assert.equal(await query(`select count(*),count(reversal_of) from public.payment_entries
        where gym_id='${gym}' and obligation_id='${term}' and method='online';`), "2|1");
      assert.equal(await query(`select count(*),sum(amount_minor*(case when reversal_of is null then 1 else -1 end))
        from public.payment_entries where gym_id='${gym}' and obligation_id='${term}';`), "3|70");
    });

    await t.test("matched subscription evidence exercises the existing local ledger without adding a member term", async () => {
      const gym = planFirstGym;
      const member = "61920000-0000-4000-8000-000000000008";
      const memberAuth = "61900000-0000-4000-8000-000000000008";
      const memberTerms = `from public.membership_assignments where (gym_id,member_id)=('${gym}','${member}')`;
      const [obligation, amount, currency, digits] = (await query(`select id,price_minor,currency,currency_minor_digits ${memberTerms};`)).split("|");
      assert.equal(amount, "100");
      const history = await query(`select jsonb_agg(to_jsonb(m) order by starts_on) from (select * ${memberTerms}) m;`);
      assert.equal(await query(`begin; ${claim} select public.recognize_billing_obligation('${gym}','${obligation}'); commit;`), "recognized");
      const attempt = await query(`begin; ${claim.replaceAll(user,memberAuth)}
        select public.start_checkout('${gym}','${obligation}','${randomUUID()}'); commit;`);
      assert.match(attempt,/^[0-9a-f-]{36}$/);
      const evidenceBinding = { account: "acct_LedgerFixture", customer: "cus_LedgerFixture", subscription: "sub_LedgerFixture",
        price: "price_LedgerFixture", invoice: "in_LedgerFixture", domain: "gym_membership", obligation, currency, amount,
        currencyMinorDigits: Number(digits),
        periodStart: 1796280000, periodEnd: 1798958400 };
      const provider = stripeInvoiceFixture(evidenceBinding);
      const entryCount = `select count(*) from public.payment_entries where gym_id='${gym}' and obligation_id='${obligation}';`;
      assert.equal(reconciledSubscriptionInvoice(evidenceBinding,{...provider,account:"acct_ForeignFixture"}),null);
      provider.paymentIntent.status = "requires_payment_method";
      assert.equal(reconciledSubscriptionInvoice(evidenceBinding,provider),null);
      assert.equal(await query(entryCount), "0");
      provider.paymentIntent.status = "succeeded";
      const candidate = reconciledSubscriptionInvoice(evidenceBinding,provider);
      assert.ok(candidate);
      // Exercise only the local simulator connection. This assertion creates no Stripe account or ledger route.
      const settlement = `select studio_private.apply_payment_event('simulator','qa-race-merchant','${attempt}',
        '${candidate.invoice}','settled',${candidate.amount},'${candidate.currency}');`;
      const ingest = "set local role studio_online_ingest;";
      const repeated = await assertRace(settlement,settlement,null,{ firstSetup: ingest, secondSetup: ingest });
      assert.equal(repeated.leader,"settled");
      assert.equal(repeated.follower,"duplicate");
      assert.equal(await query(`begin; ${ingest} select studio_private.apply_payment_event('simulator','qa-race-merchant','${attempt}',
        'local-older-failure','failed',${candidate.amount},'${candidate.currency}'); commit;`),"ignored");
      assert.equal(await query(entryCount),"1");
      assert.equal(await query(`select jsonb_agg(to_jsonb(m) order by starts_on) from (select * ${memberTerms}) m;`),history);
    });

    await t.test("competing CRM conversions and referral reviews preserve one walk-in and one recognition point", async () => {
      const gym = planFirstGym;
      const referrer = "61920000-0000-4000-8000-000000000007";
      const call = (kind, data, lead = null, revision = null, request = randomUUID()) =>
        `public.crm_write('${gym}',${lead ? `'${lead}'` : "null"},${revision ?? "null"},'${request}','${kind}','${JSON.stringify(data)}')`;
      const command = async (...args) => JSON.parse(await query(`begin; ${claim} select ${call(...args)}; commit;`));
      const { id: program } = await command("program_create",{title:"CRM concurrency recognition"});
      assert.match(program,/^[a-f0-9-]{36}$/);
      assert.equal((await command("code_create",{id:program,number:"CLASS-0"})).status,"saved");
      const code=await query(`select code from studio_private.crm_codes where (gym_id,program_id,member_id)=('${gym}','${program}','${referrer}');`);
      const {id:lead} = await command("lead_create",{name:"Synthetic CRM concurrency enquiry",source:"referral",code,email:"crm-race@example.test"});
      const convert = (number, req) => `select ${call("convert",{mode:"walk_in",number},lead,1,req)}->>'status';`;
      const created = await assertRace(convert("CRM-RACE"),convert("CRM-DUPE"));
      assert.equal(created.leader,"saved");
      assert.equal(created.follower,"already_converted");
      const award = `select ${call("review",{decision:"approved",note:"Synthetic check"},lead,2)}->>'status';`;
      const reviewed = await assertRace(award,award);
      assert.equal(reviewed.leader,"saved");
      assert.equal(reviewed.follower,"saved");
      assert.equal(await query(`select count(*) from public.members where gym_id='${gym}' and member_number in ('CRM-RACE','CRM-DUPE') and user_id is null;`),"1");
      assert.equal(await query(`select count(*),sum(points) from studio_private.crm_points where (gym_id,lead_id)=('${gym}','${lead}');`),"1|1");
      assert.equal(await query(`select count(*) from public.membership_assignments a join studio_private.crm_leads l
        on (l.gym_id,l.converted_member)=(a.gym_id,a.member_id) where l.id='${lead}';`),"0");
    });

    await t.test("concurrent retention reports cannot bypass the shared reporting budget", async () => {
      const reportingAdmin = randomUUID();
      const reportingClaim = claim.replaceAll(user,reportingAdmin);
      await query(`insert into auth.users(id,email) values('${reportingAdmin}','reporting-race@example.test');
        insert into public.gym_members(gym_id,user_id,role,status) values('${planFirstGym}','${reportingAdmin}','gym_admin','active');`);
      await query(`insert into studio_private.operation_budgets(actor,operation,minute,used)
        values('${reportingAdmin}','report',date_trunc('minute',clock_timestamp())+interval '3 minutes',29);`);
      const call = `select public.retention_board('${planFirstGym}','people','all','',0)->>'kind';`;
      const raced = await assertRace(call,call,undefined,{firstSetup:reportingClaim,secondSetup:reportingClaim});
      assert.equal(raced.leader,"ready");
      assert.equal(raced.follower,"limited");
      assert.equal(await query(`select used from studio_private.operation_budgets where actor='${reportingAdmin}' and operation='report';`),"30");
    });

    await t.test("competing branding edits produce one version and one private audit event", async () => {
      const save = (name) => `select coalesce(public.save_gym_branding('${planFirstGym}',0,false,
        jsonb_build_object('display_name','${name}'))::text,'stale');`;
      const raced = await assertRace(save("First Studio"), save("Second Studio"));
      assert.equal(raced.leader, "1");
      assert.equal(raced.follower, "stale");
      assert.equal(await query(`select display_name,revision from public.gym_branding where gym_id='${planFirstGym}'`), "First Studio|1");
      assert.equal(await query(`select action,revision,actor_id from studio_private.gym_branding_activity where gym_id='${planFirstGym}'`), `save|1|${user}`);
    });

    await t.test("racing provisioning and acceptance create one gym and one first Admin", async () => {
      const staff = "61900000-0000-4000-8000-000000000021";
      const recipient = "61900000-0000-4000-8000-000000000022";
      const request = "61900000-0000-4000-8000-000000000023";
      const identity = (id, fields) => claim.replaceAll(user,id).replace('"role":"authenticated"',
        JSON.stringify({role:"authenticated",...fields}).slice(1,-1));
      const recipientSession = identity(recipient,{aal:"aal1"});
      await query(`
        insert into auth.users(id,email,email_confirmed_at) values
          ('${staff}','race-staff@example.test',now()),('${recipient}','race-recipient@example.test',now());
        insert into auth.mfa_factors(user_id,status,factor_type) values ('${staff}','verified','totp');
        select studio_private.platform_operator_maintenance('${staff}','bootstrap',
          array['overview','provision','gym_status'],'OPS-RACE');
      `);
      const verifiedAt = Number(await query(`select totp_verified_after from studio_private.platform_operators where user_id='${staff}';`));
      assert.ok(Number.isSafeInteger(verifiedAt) && verifiedAt > 0);
      const staffSession = identity(staff,{aal:"aal2",amr:[{method:"totp",timestamp:verifiedAt}]});
      const provision = `select public.platform_provision('${request}','Race studio','race-provision','UTC','USD','race-recipient@example.test','active');`;
      const prepared = await assertRace(provision,provision,undefined,{firstSetup:staffSession,secondSetup:staffSession});
      assert.match(prepared.leader,/^created$/m);
      assert.equal(prepared.follower,"unchanged");
      const invitation = await query(`select id from studio_private.platform_invitations where request_id='${request}';`);
      assert.match(invitation,/^[0-9a-f-]{36}$/);
      const accept = `select public.platform_accept('${invitation}','Synthetic Race Admin');`;
      const accepted = await assertRace(accept,accept,undefined,{firstSetup:recipientSession,secondSetup:recipientSession});
      assert.match(accepted.leader,/^accepted$/m);
      assert.equal(accepted.follower,"already_accepted");
      assert.equal(await query(`select g.status,count(m.id) from public.gyms g join public.gym_members m
        on m.gym_id=g.id where g.slug='race-provision' and m.user_id='${recipient}' and m.role='gym_admin' group by g.status;`),"active|1");
      const revoke = `select studio_private.platform_operator_maintenance('${staff}','revoke',null,'OPS-REVOKE');`;
      await assertRace(revoke,provision,/42501:/,{firstSetup:"",secondSetup:staffSession});
    });

    await t.test("a competing worker skips a leased notification and the callback commits once", async () => {
      const gym = planFirstGym;
      const member = "61900000-0000-4000-8000-000000000007";
      await query(`update auth.users set email_confirmed_at=now() where id='${member}';
        insert into studio_private.communication_channels(gym_id,channel,enabled) values('${gym}','email',true);
        insert into studio_private.communication_rules(gym_id,quiet_start,quiet_end) values('${gym}','00:00','00:00');`);
      const memberClaim = claim.replaceAll(user, member);
      assert.equal(await query(`begin; ${memberClaim} select public.communication_preference('${gym}','email','service',true); commit;`), "t");
      const event = "4cf42c35-b47c-47d5-a3a0-90b655aedfbb";
      assert.equal(await query(`set role studio_communication_owner;
        select studio_private.comm_enqueue('${gym}','${member}','member','class_cancelled','${event}','worker-race');`), "t");
      const client = new pg.Client({ host: "127.0.0.1", port, user: "studio_test", database: "postgres", ssl: false });
      await client.connect();
      try {
        await client.query("begin; set local role studio_communication_worker");
        const lease = (await client.query("select studio_private.comm_claim() as job")).rows[0].job;
        assert.equal(lease.state, "leased");
        assert.equal(await query("set role studio_communication_worker; select studio_private.comm_claim();", "communication_follower"), "");
        await client.query("commit");
        await client.query("set role studio_communication_worker");
        assert.equal((await client.query("select studio_private.comm_result($1,$2,'accepted') as ok", [lease.id, lease.lease])).rows[0].ok, true);
        const callback = "27b143ef-703d-4abe-800e-d6abb81224f2";
        const transitions = await Promise.all([
          client.query("select studio_private.comm_callback($1,$2,$3,true) as ok", [lease.id, lease.lease, callback]).then(result => result.rows[0].ok),
          query(`set role studio_communication_worker; select studio_private.comm_callback('${lease.id}','${lease.lease}','${callback}',true);`).then(value => value === "t"),
        ]);
        assert.equal(transitions.filter(Boolean).length, 1);
        assert.equal(await query(`select count(*) from studio_private.communication_delivery_log where delivery_id='${lease.id}' and activity='claimed';`), "1");
      } finally {
        await client.end();
      }
    });

    await t.test("concurrent nutrition log retries and corrections keep one consistent history", async () => {
      const gym = planFirstGym;
      const memberUser = randomUUID();
      const assigned = randomUUID();
      await query(`insert into auth.users(id,email) values ('${memberUser}','nutrition-race@example.test');
        insert into public.gym_members(gym_id,user_id,role,status) values ('${gym}','${memberUser}','member','active');
        insert into public.members(id,gym_id,user_id,member_number,full_name)
          values ('${assigned}','${gym}','${memberUser}','NUT-RACE','Synthetic Nutrition Race');`);
      const memberClaim = claim.replaceAll(user, memberUser);
      const retry = randomUUID();
      const log = `select public.nutrition_write('${gym}','member','${retry}','log',
        jsonb_build_object('day',(now() at time zone 'UTC')::date,'meal','water','portion','250'));`;
      const results = await assertRace(log, log, null, { firstSetup: memberClaim, secondSetup: memberClaim });
      assert.equal(results.leader, "t");
      assert.equal(results.follower, "t");
      const entry = await query(`select id from studio_private.nutrition_diary where (gym_id,member_id)=('${gym}','${assigned}');`);
      assert.match(entry,/^[a-f0-9-]{36}$/);
      const correct = amount => `select public.nutrition_write('${gym}','member','${randomUUID()}','correct',
        jsonb_build_object('id','${entry}','version',1,'portion','${amount}','voided',false));`;
      await assertRace(correct("300"), correct("275"), /40001/, { firstSetup: memberClaim, secondSetup: memberClaim });
      assert.equal(await query(`select string_agg(portion::text,',' order by version) from studio_private.nutrition_diary_revisions
        where (gym_id,entry_id)=('${gym}','${entry}');`), "250,300");
    });

    await t.test("competing progress readings and sharing updates preserve revisions", async () => {
      const gym = planFirstGym;
      const memberUser = randomUUID();
      const trainer = randomUUID();
      const customer = randomUUID();
      const assignment = randomUUID();
      await query(`insert into auth.users(id,email) values ('${memberUser}','progress-race@example.test'),
        ('${trainer}','progress-trainer-race@example.test');
        insert into public.gym_members(gym_id,user_id,role,status) values
          ('${gym}','${memberUser}','member','active'),('${gym}','${trainer}','trainer','active');
        insert into public.members(id,gym_id,user_id,member_number,full_name)
          values ('${customer}','${gym}','${memberUser}','PGR-RACE','Synthetic Progress Race');
        insert into public.trainer_assignments(id,gym_id,member_id,trainer_id) values
          ('${assignment}','${gym}','${customer}','${trainer}');`);
      const memberClaim = claim.replaceAll(user, memberUser);
      const scope = { firstSetup: memberClaim, secondSetup: memberClaim };
      const entry = `select public.member_progress_write('${gym}','${randomUUID()}','measurement','{"version":0,"weight":"70.5"}');`;
      const result = await assertRace(entry, entry, null, scope);
      assert.equal(result.leader, "t");
      assert.equal(result.follower, "t");
      assert.equal(await query(`select count(*) from studio_private.progress_entries where (gym_id,member_id)=('${gym}','${customer}');`), "1");
      const share = enabled => `select public.member_progress_write('${gym}','${randomUUID()}','share',
        jsonb_build_object('id','${assignment}','version',0,'training',${enabled},'measurements',false));`;
      await assertRace(share(false), share(true), /40001/, scope);
      assert.equal(await query(`select training,version from studio_private.progress_sharing where assignment_id='${assignment}';`), "f|1");
    });

    await t.test("concurrent verified media replacements preserve one active slot and its history", async () => {
      const gym = planFirstGym;
      const exercise = randomUUID();
      await query(`insert into public.exercises(id,gym_id,name,instructions,muscle_group,equipment,kind)
        values ('${exercise}','${gym}','Synthetic press','Keep a steady pace.','Shoulders','None','reps');`);
      async function reserve(marker) {
        return JSON.parse(await query(`begin; ${claim}
          select public.exercise_media_reserve('${gym}','gym_admin','${exercise}','${randomUUID()}',
            jsonb_build_object('kind','photo','mime','image/png','bytes',128,'sha256',repeat('${marker}',64),
              'width',16,'height',16,'description','Synthetic concurrent image','provenance','Local fixture'));
          commit;`)).id;
      }
      const first = await reserve("a");
      const second = await reserve("b");
      const verify = (asset, marker) => `select studio_private.exercise_media_verify('${gym}','${asset}','${user}',repeat('${marker}',64),128);`;
      const verificationRole = "set local role studio_exercise_media_verifier;";
      const result = await assertRace(verify(first,"a"), verify(second,"b"), null,
        { firstSetup: verificationRole, secondSetup: verificationRole });
      assert.equal(result.leader, "t");
      assert.equal(result.follower, "t");
      assert.equal(await query(`select state from studio_private.exercise_media where id='${first}';`), "archived");
      assert.equal(await query(`select state from studio_private.exercise_media where id='${second}';`), "ready");
    });

    await t.test("restores a synthetic archive into a separate local database", async () => {
      const archive = join(root,"studio-rehearsal.dump");
      const restored = "studio_restore_check";
      const local = ["-w","-h","127.0.0.1","-p",String(port),"-U","studio_test"];
      await run("pg_dump",[...local,"-Fc","--file",archive,"--dbname","postgres"]);
      await run("createdb",[...local,"--template","template0",restored]);
      await run("pg_restore",[...local,"--exit-on-error","--single-transaction","--dbname",restored,archive]);
      const restoredQuery = async sql => (await run("psql",[...local,"-X","-qAt","-v","ON_ERROR_STOP=1","-d",restored,"-c",sql])).stdout.trim();
      const snapshot = `select (select count(*) from public.gyms),(select count(*) from public.membership_assignments),
        (select count(*) from public.class_bookings where cancellation_reason='membership_revoked'),
        (select count(*) from studio_private.billing_obligations),(select sum(amount_minor) from public.payment_entries),
        (select count(*) from studio_private.platform_audit),
        (select count(*) from pg_class where relrowsecurity); `;
      assert.equal(await restoredQuery(snapshot),await query(snapshot));
      assert.equal(await restoredQuery(`select
        (select rolname from pg_roles where oid=(select proowner from pg_proc where oid='studio_private.gym_report(uuid,date,date)'::regprocedure)),
        has_table_privilege('authenticated','studio_private.billing_obligations','SELECT'),
        has_function_privilege('authenticated','studio_private.gym_report_aggregate(uuid,date,date)','EXECUTE');`),
      "studio_report_reader|f|f");
      const start = performance.now();
      assert.equal(await restoredQuery(`begin; ${claim} select public.gym_report('${planFirstGym}')->>'kind'; rollback;`),"ready");
      console.log(`Restored report round trip including psql startup took ${Math.round(performance.now()-start)} ms on synthetic fixtures.`);
      const plan = JSON.parse(await restoredQuery(`begin; ${claim}
        explain (analyze, buffers, format json)
        select member_id,checked_in_at from public.attendance
        where gym_id='${planFirstGym}' and attendance_date=(statement_timestamp() at time zone 'UTC')::date
        order by checked_in_at desc, member_id limit 20; rollback;`))[0];
      assert.equal(plan.Plan["Actual Rows"], 1, "Scoped attendance probe should read the one restored fixture visit.");
      const scan = plan.Plan.Plans?.[0] ?? plan.Plan;
      console.log(JSON.stringify({ probe: "tenant attendance page", scan: scan["Node Type"], index: scan["Index Name"] ?? null,
        rows: plan.Plan["Actual Rows"], planningMs: plan["Planning Time"], executionMs: plan["Execution Time"] }));
    });
  } finally {
    await pool.end();
    if (started) await run("pg_ctl", [...ctl, "-m", "fast", "stop"]);
    assert.equal(dirname(await realpath(root)), temp);
    await rm(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
  }
});
