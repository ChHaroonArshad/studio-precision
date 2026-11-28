begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;

select plan(38);

-- Rehearse the portal-only grant state after later member migrations.
revoke select (gym_id, full_name, member_number, status) on table public.members from authenticated;
revoke insert (gym_id, member_number, full_name) on table public.members from authenticated;
revoke select (id, created_at, updated_at), update (full_name) on table public.members from authenticated;

-- Run after both production migrations. All fixture data rolls back.
insert into auth.users (id, email) values
  ('c3000000-0000-4000-8000-000000000001', 'portal-admin@example.test'),
  ('c3000000-0000-4000-8000-000000000002', 'portal-trainer@example.test'),
  ('c3000000-0000-4000-8000-000000000003', 'portal-member@example.test'),
  ('c3000000-0000-4000-8000-000000000004', 'portal-multi@example.test'),
  ('c3000000-0000-4000-8000-000000000005', 'portal-suspended@example.test'),
  ('c3000000-0000-4000-8000-000000000006', 'portal-anonymous@example.test');

insert into public.gyms (id, name, slug, status) values
  ('c3100000-0000-4000-8000-000000000001', 'Portal Gym A', 'portal-gym-a', 'active'),
  ('c3100000-0000-4000-8000-000000000002', 'Portal Gym B', 'portal-gym-b', 'active'),
  ('c3100000-0000-4000-8000-000000000003', 'Portal Gym C', 'portal-gym-c', 'suspended');

insert into public.gym_members (gym_id, user_id, role, status) values
  ('c3100000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001', 'gym_admin', 'active'),
  ('c3100000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000002', 'trainer', 'active'),
  ('c3100000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000003', 'member', 'active'),
  ('c3100000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000004', 'member', 'active'),
  ('c3100000-0000-4000-8000-000000000002', 'c3000000-0000-4000-8000-000000000004', 'gym_admin', 'active'),
  ('c3100000-0000-4000-8000-000000000003', 'c3000000-0000-4000-8000-000000000005', 'gym_admin', 'active');

select results_eq(
  $$select table_name::text collate pg_catalog."default", column_name::text collate pg_catalog."default"
    from information_schema.columns
    where table_schema = 'public' and table_name in ('gym_members', 'gyms')
      and pg_catalog.has_column_privilege(
        'authenticated', pg_catalog.format('%I.%I', table_schema, table_name), column_name, 'SELECT'
      )
    order by table_name, column_name$$,
  $$values ('gym_members'::text, 'gym_id'::text), ('gym_members', 'role'), ('gym_members', 'status'),
    ('gym_members', 'user_id'), ('gyms', 'id'), ('gyms', 'name'), ('gyms', 'status')$$,
  'authenticated has exactly the seven portal columns'
);
select ok(
  not pg_catalog.has_table_privilege('authenticated', 'public.gyms', 'SELECT')
    and not pg_catalog.has_table_privilege('authenticated', 'public.gym_members', 'SELECT')
    and not pg_catalog.has_any_column_privilege('authenticated', 'public.gyms', 'SELECT WITH GRANT OPTION')
    and not pg_catalog.has_any_column_privilege('authenticated', 'public.gym_members', 'SELECT WITH GRANT OPTION'),
  'neither portal table has a table-wide SELECT grant or delegated column grants'
);
select ok(not exists (
  select 1 from (values ('public.gyms'), ('public.gym_members')) as targets(name)
  where pg_catalog.has_any_column_privilege('authenticated', targets.name, 'INSERT, UPDATE, REFERENCES')
    or pg_catalog.has_table_privilege('authenticated', targets.name, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
), 'authenticated has no write or maintenance grants on the portal tables');
select is(
  (select count(*) from pg_catalog.pg_class
    where oid in ('public.gyms'::regclass, 'public.gym_members'::regclass) and relrowsecurity),
  2::bigint, 'both portal tables enforce RLS'
);
select ok(not exists (
  select 1 from (values ('public.profiles'), ('public.members')) as targets(name)
  where pg_catalog.has_any_column_privilege('authenticated', targets.name, 'SELECT, INSERT, UPDATE, REFERENCES')
    or pg_catalog.has_table_privilege('authenticated', targets.name, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
), 'authenticated still has no access to profiles or customer records');
select ok(not exists (
  select 1 from (values ('anon'), ('service_role')) as roles(name)
  cross join (values ('public.gyms'), ('public.gym_members')) as targets(name)
  where pg_catalog.has_any_column_privilege(roles.name, targets.name, 'SELECT, INSERT, UPDATE, REFERENCES')
    or pg_catalog.has_table_privilege(roles.name, targets.name, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
), 'anon and service_role have no direct portal grants');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = 'c3000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"c3000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000001'::uuid, 'admin subject is correct');
select results_eq(
  $$select gm.gym_id, gm.user_id, gm.role, gm.status, g.id, g.name, g.status
    from public.gym_members gm join public.gyms g on g.id = gm.gym_id
    where gm.user_id = auth.uid() and gm.status = 'active' and g.status = 'active'
      and gm.gym_id = 'c3100000-0000-4000-8000-000000000001'$$,
  $$values ('c3100000-0000-4000-8000-000000000001'::uuid, 'c3000000-0000-4000-8000-000000000001'::uuid,
    'gym_admin'::text, 'active'::text, 'c3100000-0000-4000-8000-000000000001'::uuid,
    'Portal Gym A'::text, 'active'::text)$$,
  'the exact authorization projection and filters work under the ordinary admin session'
);
select is((select count(gym_id) from public.gym_members
    where gym_id = 'c3100000-0000-4000-8000-000000000002'),
  0::bigint, 'Gym A admin cannot read Gym B memberships through the raw table');
select is((select count(id) from public.gyms
    where id = 'c3100000-0000-4000-8000-000000000002'),
  0::bigint, 'Gym A admin cannot read Gym B metadata through the raw table');
select is((select count(user_id) from public.gym_members), 4::bigint,
  'the existing Gym Admin policy still permits the approved roster columns in their own gym');
select throws_ok($$select * from public.gyms$$, '42501', null, 'gym wildcard SELECT is denied');
select throws_ok($$select * from public.gym_members$$, '42501', null, 'membership wildcard SELECT is denied');
select throws_ok($$update public.gym_members set role = 'member'$$, '42501', null, 'admin cannot modify roles');
select throws_ok($$insert into public.gyms (name, slug, status) values ('Denied', 'denied', 'active')$$,
  '42501', null, 'admin cannot create gyms');
select throws_ok($$delete from public.gym_members$$, '42501', null, 'admin cannot delete membership rows');
select throws_ok($$select id from public.profiles$$, '42501', null, 'admin cannot read profiles through the portal grant');
select throws_ok($$select id from public.members$$, '42501', null, 'admin cannot read customer records through the portal grant');

set local request.jwt.claim.sub = 'c3000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"c3000000-0000-4000-8000-000000000002","role":"authenticated","user_metadata":{"role":"gym_admin"}}';
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000002'::uuid, 'trainer subject is correct');
select is((select role from public.gym_members where user_id = auth.uid()), 'trainer'::text, 'trainer resolves their stored role');
select is((select count(gym_id) from public.gym_members where role = 'gym_admin'), 0::bigint,
  'trainer cannot resolve a Gym Admin role from metadata or another roster entry');
select is((select count(gym_id) from public.gym_members), 1::bigint, 'trainer can read only their own membership');

set local request.jwt.claim.sub = 'c3000000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"c3000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000003'::uuid, 'member subject is correct');
select is((select role from public.gym_members where user_id = auth.uid()), 'member'::text, 'member resolves their stored role');
select is((select count(gym_id) from public.gym_members where role = 'trainer'), 0::bigint, 'member cannot resolve a Trainer role');

set local request.jwt.claim.sub = 'c3000000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"c3000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000004'::uuid, 'multi-gym subject is correct');
select results_eq(
  $$select g.name, gm.role from public.gym_members gm join public.gyms g on g.id = gm.gym_id
    where gm.user_id = auth.uid() and gm.status = 'active' and g.status = 'active' order by g.name$$,
  $$values ('Portal Gym A'::text, 'member'::text), ('Portal Gym B', 'gym_admin')$$,
  'the chooser resolves the stored role separately for each active gym'
);

reset role;
update public.gym_members set status = 'revoked' where user_id = 'c3000000-0000-4000-8000-000000000004';
set local role authenticated;
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000004'::uuid, 'same subject remains after membership revocation');
select ok(
  not exists (select id from public.gyms) and not exists (select gym_id from public.gym_members),
  'revocation removes tenant access without requiring a new token'
);

set local request.jwt.claim.sub = 'c3000000-0000-4000-8000-000000000005';
set local "request.jwt.claims" = '{"sub":"c3000000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000005'::uuid, 'suspended gym admin subject is correct');
select ok(
  not exists (select id from public.gyms) and not exists (select gym_id from public.gym_members),
  'a suspended gym and its active admin membership are hidden'
);

set local request.jwt.claim.sub = 'c3000000-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"c3000000-0000-4000-8000-000000000006","role":"authenticated","is_anonymous":true}';
select is(auth.uid(), 'c3000000-0000-4000-8000-000000000006'::uuid, 'anonymous Auth session has a subject');
select ok(
  not exists (select id from public.gyms) and not exists (select gym_id from public.gym_members),
  'unprovisioned anonymous Auth session sees neither portal table rows'
);

set local request.jwt.claim.sub = '';
set local "request.jwt.claims" = '{"role":"authenticated"}';
select is(auth.uid(), null::uuid, 'authenticated role without a subject has no identity');
select ok(
  not exists (select id from public.gyms) and not exists (select gym_id from public.gym_members),
  'a request with no verified subject resolves no gyms or memberships'
);

set local request.jwt.claim.role = 'anon';
set local "request.jwt.claims" = '{"role":"anon"}';
set local role anon;
select throws_ok($$select name from public.gyms$$, '42501', null, 'guest role cannot read gym names');
select throws_ok($$select role from public.gym_members$$, '42501', null, 'guest role cannot read memberships');

set local request.jwt.claim.role = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';
set local role service_role;
select throws_ok($$select role from public.gym_members$$, '42501', null, 'service role still lacks the membership grant');

reset role;
select * from finish();
rollback;
