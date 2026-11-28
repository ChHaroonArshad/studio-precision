begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;

select plan(47);

insert into auth.users (id, email) values
  ('e6000000-0000-4000-8000-000000000001', 'profile-admin-a@example.test'),
  ('e6000000-0000-4000-8000-000000000002', 'profile-admin-b@example.test'),
  ('e6000000-0000-4000-8000-000000000003', 'profile-trainer@example.test'),
  ('e6000000-0000-4000-8000-000000000004', 'profile-member@example.test'),
  ('e6000000-0000-4000-8000-000000000005', 'profile-revoked@example.test'),
  ('e6000000-0000-4000-8000-000000000006', 'profile-suspended@example.test');

insert into public.gyms (id, name, slug, status) values
  ('e6100000-0000-4000-8000-000000000001', 'Profile Gym A', 'profile-gym-a', 'active'),
  ('e6100000-0000-4000-8000-000000000002', 'Profile Gym B', 'profile-gym-b', 'active'),
  ('e6100000-0000-4000-8000-000000000003', 'Profile Gym C', 'profile-gym-c', 'suspended');

insert into public.gym_members (gym_id, user_id, role, status) values
  ('e6100000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000001', 'gym_admin', 'active'),
  ('e6100000-0000-4000-8000-000000000002', 'e6000000-0000-4000-8000-000000000002', 'gym_admin', 'active'),
  ('e6100000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000003', 'trainer', 'active'),
  ('e6100000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000004', 'member', 'active'),
  ('e6100000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000005', 'gym_admin', 'revoked'),
  ('e6100000-0000-4000-8000-000000000003', 'e6000000-0000-4000-8000-000000000006', 'gym_admin', 'active');

insert into public.members (id, gym_id, user_id, member_number, full_name, status, created_at, updated_at) values
  ('e6200000-0000-4000-8000-000000000001', 'e6100000-0000-4000-8000-000000000001', 'e6000000-0000-4000-8000-000000000004', 'A-01', 'Gym A original', 'active', '2000-01-01 00:00:00+00', '2000-01-01 00:00:00+00'),
  ('e6200000-0000-4000-8000-000000000002', 'e6100000-0000-4000-8000-000000000002', null, 'B-01', 'Gym B original', 'active', '2000-01-01 00:00:00+00', '2000-01-01 00:00:00+00'),
  ('e6200000-0000-4000-8000-000000000003', 'e6100000-0000-4000-8000-000000000001', null, 'A-02', 'Archived original', 'archived', '2000-01-01 00:00:00+00', '2000-01-01 00:00:00+00'),
  ('e6200000-0000-4000-8000-000000000004', 'e6100000-0000-4000-8000-000000000003', null, 'C-01', 'Suspended original', 'active', '2000-01-01 00:00:00+00', '2000-01-01 00:00:00+00');

create temporary table original_profiles on commit drop as
  select id, to_jsonb(members) as record from public.members where id::text like 'e6200000-%';

select is((select array_agg(column_name::text collate pg_catalog."default" order by column_name)
  from information_schema.columns where table_schema = 'public' and table_name = 'members'
    and has_column_privilege('authenticated', 'public.members', column_name, 'SELECT')),
  array['created_at','full_name','gym_id','id','member_number','status','updated_at']::text[], 'only safe profile and directory columns are readable');
select is((select array_agg(column_name::text collate pg_catalog."default" order by column_name)
  from information_schema.columns where table_schema = 'public' and table_name = 'members'
    and has_column_privilege('authenticated', 'public.members', column_name, 'UPDATE')),
  array['full_name']::text[], 'only the full name is editable');
select ok(not has_table_privilege('authenticated', 'public.members', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN')
  and not has_any_column_privilege('authenticated', 'public.members', 'SELECT WITH GRANT OPTION, UPDATE WITH GRANT OPTION'), 'no broad grants or grant options');
select ok(not has_any_column_privilege('anon', 'public.members', 'SELECT, UPDATE')
  and not has_any_column_privilege('service_role', 'public.members', 'SELECT, UPDATE'), 'guest and service roles have no profile permissions');
select ok((select relrowsecurity from pg_class where oid = 'public.members'::regclass), 'RLS remains enabled');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = 'e6000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"e6000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'e6000000-0000-4000-8000-000000000001'::uuid, 'Gym A admin subject is correct');
select results_eq($$select id, gym_id, full_name, member_number, status, created_at, updated_at from public.members
  where id = 'e6200000-0000-4000-8000-000000000001' and gym_id = 'e6100000-0000-4000-8000-000000000001'$$,
  $$values ('e6200000-0000-4000-8000-000000000001'::uuid, 'e6100000-0000-4000-8000-000000000001'::uuid,
    'Gym A original'::text, 'A-01'::text, 'active'::text, '2000-01-01 00:00:00+00'::timestamptz, '2000-01-01 00:00:00+00'::timestamptz)$$,
  'the exact authorized profile query returns the permitted record');
select is((select count(id) from public.members where id = 'e6200000-0000-4000-8000-000000000002'), 0::bigint, 'Gym B UUID is hidden from Gym A admin');
select is((select status from public.members where id = 'e6200000-0000-4000-8000-000000000003'), 'archived'::text, 'the admin can read archived profile data');
select throws_ok($$select user_id from public.members$$, '42501', null, 'linked identities are protected');
select throws_ok($$select * from public.members$$, '42501', null, 'wildcard profile reads are denied');

select results_eq($$with changed as (update public.members set full_name = 'Gym A renamed'
  where gym_id = 'e6100000-0000-4000-8000-000000000001' and id = 'e6200000-0000-4000-8000-000000000001'
    and status = 'active' and updated_at = '2000-01-01 00:00:00+00' returning 1)
  select count(*) from changed$$, $$values (1::bigint)$$, 'the exact update succeeds and counts one row without returning fields');
select is((select full_name from public.members where id = 'e6200000-0000-4000-8000-000000000001'), 'Gym A renamed'::text, 'the new full name is readable');
select ok((select updated_at > created_at from public.members where id = 'e6200000-0000-4000-8000-000000000001'), 'the timestamp trigger runs on the permitted update');
select results_eq($$with changed as (update public.members set full_name = 'Stale attempt'
  where gym_id = 'e6100000-0000-4000-8000-000000000001' and id = 'e6200000-0000-4000-8000-000000000001'
    and status = 'active' and updated_at = '2000-01-01 00:00:00+00' returning 1)
  select count(*) from changed$$, $$values (0::bigint)$$, 'a stale timestamp cannot overwrite the newer name');
select results_eq($$with changed as (update public.members set full_name = 'Archive attempt'
  where id = 'e6200000-0000-4000-8000-000000000003' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'RLS blocks changing an archived member even without a status filter');
select results_eq($$with changed as (update public.members set full_name = 'Cross-tenant attempt'
  where id = 'e6200000-0000-4000-8000-000000000002' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'RLS prevents an update to another gym by UUID');
select throws_ok($$update public.members set full_name = '   ' where id = 'e6200000-0000-4000-8000-000000000001'$$, '23514', null, 'blank names are rejected');
select throws_ok($$update public.members set full_name = repeat('n',201) where id = 'e6200000-0000-4000-8000-000000000001'$$, '23514', null, 'names longer than 200 characters are rejected');
select throws_ok($$update public.members set member_number = 'REPLACED' where id = 'e6200000-0000-4000-8000-000000000001'$$, '42501', null, 'member number cannot be changed');
select throws_ok($$update public.members set gym_id = 'e6100000-0000-4000-8000-000000000002' where id = 'e6200000-0000-4000-8000-000000000001'$$, '42501', null, 'tenant cannot be changed');
select throws_ok($$update public.members set user_id = null where id = 'e6200000-0000-4000-8000-000000000001'$$, '42501', null, 'linked identity cannot be changed');
select throws_ok($$update public.members set status = 'archived' where id = 'e6200000-0000-4000-8000-000000000001'$$, '42501', null, 'status cannot be changed');
select throws_ok($$update public.members set id = 'e6200000-0000-4000-8000-000000000005' where id = 'e6200000-0000-4000-8000-000000000001'$$, '42501', null, 'stable ID cannot be changed');
select throws_ok($$update public.members set updated_at = now() where id = 'e6200000-0000-4000-8000-000000000001'$$, '42501', null, 'timestamp cannot be supplied by the caller');
select throws_ok($$update public.members set full_name = 'Protected return attempt'
  where id = 'e6200000-0000-4000-8000-000000000001' returning user_id$$, '42501', null, 'mutation representations cannot expose an identity link');

set local request.jwt.claim.sub = 'e6000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"e6000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(auth.uid(), 'e6000000-0000-4000-8000-000000000002'::uuid, 'Gym B admin subject is correct');
select is((select full_name from public.members where id = 'e6200000-0000-4000-8000-000000000002'), 'Gym B original'::text, 'Gym B admin can view only their own record');

set local request.jwt.claim.sub = 'e6000000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"e6000000-0000-4000-8000-000000000003","role":"authenticated","user_metadata":{"role":"gym_admin"}}';
select is(auth.uid(), 'e6000000-0000-4000-8000-000000000003'::uuid, 'trainer subject is correct');
select is((select count(id) from public.members), 0::bigint, 'trainer data access remains denied');
select results_eq($$with changed as (update public.members set full_name = 'Trainer attempt' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'trainer metadata cannot authorize an update');

set local request.jwt.claim.sub = 'e6000000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"e6000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'e6000000-0000-4000-8000-000000000004'::uuid, 'linked member subject is correct');
select results_eq($$select id from public.members$$, $$values ('e6200000-0000-4000-8000-000000000001'::uuid)$$,
  'the existing self-read policy exposes only the linked active record');
select results_eq($$with changed as (update public.members set full_name = 'Self edit attempt' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'even a linked member cannot change their name');

set local request.jwt.claim.sub = 'e6000000-0000-4000-8000-000000000005';
set local "request.jwt.claims" = '{"sub":"e6000000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(auth.uid(), 'e6000000-0000-4000-8000-000000000005'::uuid, 'revoked admin subject is correct');
select is((select count(id) from public.members), 0::bigint, 'revoked membership cannot see profiles');
select results_eq($$with changed as (update public.members set full_name = 'Revoked attempt' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'revoked admin cannot update members');

set local request.jwt.claim.sub = 'e6000000-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"e6000000-0000-4000-8000-000000000006","role":"authenticated"}';
select is(auth.uid(), 'e6000000-0000-4000-8000-000000000006'::uuid, 'suspended gym admin subject is correct');
select is((select count(id) from public.members), 0::bigint, 'suspended gyms cannot expose profiles');
select results_eq($$with changed as (update public.members set full_name = 'Suspended attempt' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'suspended gym admin cannot update members');

set local request.jwt.claim.sub = '';
set local "request.jwt.claims" = '{"role":"authenticated"}';
select is(auth.uid(), null::uuid, 'missing subject is cleared');
select results_eq($$with changed as (update public.members set full_name = 'No-subject attempt' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'a request without a subject cannot update members');

set local role anon;
set local request.jwt.claim.role = 'anon';
set local "request.jwt.claims" = '{"role":"anon"}';
select throws_ok($$select created_at from public.members$$, '42501', null, 'guest cannot read profiles');
select throws_ok($$update public.members set full_name = 'Guest attempt'$$, '42501', null, 'guest cannot update profiles');

reset role;
select is((select full_name from public.members where id = 'e6200000-0000-4000-8000-000000000001'), 'Gym A renamed'::text, 'the confirmed name survived all failed attempts');
select results_eq($$select id, to_jsonb(members) - array['full_name','updated_at'] from public.members
  where id = 'e6200000-0000-4000-8000-000000000001'$$,
  $$select id, record - array['full_name','updated_at'] from original_profiles where id = 'e6200000-0000-4000-8000-000000000001'$$,
  'the allowed edit preserves every protected value');
select results_eq($$select id, to_jsonb(members) from public.members
  where id in (select id from original_profiles) and id <> 'e6200000-0000-4000-8000-000000000001' order by id$$,
  $$select id, record from original_profiles where id <> 'e6200000-0000-4000-8000-000000000001' order by id$$,
  'failed writes leave all other rows byte-for-byte unchanged');

select * from finish();
rollback;
