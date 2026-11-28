begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;

select plan(41);

-- Rehearse the original insert-only mutation permissions before the profile grant.
revoke select (id, created_at, updated_at), update (full_name) on table public.members from authenticated;

-- Use ordinary database roles against synthetic fixtures. All data rolls back.
insert into auth.users (id, email) values
  ('e5000000-0000-4000-8000-000000000001', 'walk-in-admin-a@example.test'),
  ('e5000000-0000-4000-8000-000000000002', 'walk-in-admin-b@example.test'),
  ('e5000000-0000-4000-8000-000000000003', 'walk-in-trainer@example.test'),
  ('e5000000-0000-4000-8000-000000000004', 'walk-in-member@example.test'),
  ('e5000000-0000-4000-8000-000000000005', 'walk-in-revoked@example.test'),
  ('e5000000-0000-4000-8000-000000000006', 'walk-in-suspended@example.test'),
  ('e5000000-0000-4000-8000-000000000007', 'walk-in-anonymous@example.test');

insert into public.gyms (id, name, slug, status) values
  ('e5100000-0000-4000-8000-000000000001', 'Walk-in Gym A', 'walk-in-gym-a', 'active'),
  ('e5100000-0000-4000-8000-000000000002', 'Walk-in Gym B', 'walk-in-gym-b', 'active'),
  ('e5100000-0000-4000-8000-000000000003', 'Walk-in Gym C', 'walk-in-gym-c', 'suspended');

insert into public.gym_members (gym_id, user_id, role, status) values
  ('e5100000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000001', 'gym_admin', 'active'),
  ('e5100000-0000-4000-8000-000000000002', 'e5000000-0000-4000-8000-000000000002', 'gym_admin', 'active'),
  ('e5100000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000003', 'trainer', 'active'),
  ('e5100000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000004', 'member', 'active'),
  ('e5100000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000005', 'gym_admin', 'revoked'),
  ('e5100000-0000-4000-8000-000000000003', 'e5000000-0000-4000-8000-000000000006', 'gym_admin', 'active');

insert into public.members (gym_id, user_id, member_number, full_name, status) values
  ('e5100000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000004', 'EXISTING', 'Original Gym A', 'active'),
  ('e5100000-0000-4000-8000-000000000002', null, 'EXISTING', 'Original Gym B', 'archived');

create temporary table walk_in_originals on commit drop as
  select id, to_jsonb(members) as record from public.members where member_number = 'EXISTING';

select is(
  (select array_agg(column_name::text collate pg_catalog."default" order by column_name) from information_schema.columns
    where table_schema = 'public' and table_name = 'members'
      and has_column_privilege('authenticated', 'public.members', column_name, 'INSERT')),
  array['full_name', 'gym_id', 'member_number']::text[], 'only three columns are insertable'
);
select ok(not has_table_privilege('authenticated', 'public.members', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN')
  and not has_any_column_privilege('authenticated', 'public.members', 'UPDATE, REFERENCES, INSERT WITH GRANT OPTION'),
  'no broad grants, mutation of existing rows, or delegation');
select ok(not has_any_column_privilege('anon', 'public.members', 'INSERT')
  and not has_any_column_privilege('service_role', 'public.members', 'INSERT'), 'guest and service role have no direct insert grant');
select ok((select relrowsecurity from pg_class where oid = 'public.members'::regclass), 'RLS is enabled');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000001'::uuid, 'Gym A admin subject is correct');
select lives_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'WALK-1', 'Walk-in A')$$,
  'the application can insert without returning protected columns');
select results_eq($$select full_name, member_number, status from public.members where member_number = 'WALK-1'$$,
  $$values ('Walk-in A'::text, 'WALK-1'::text, 'active'::text)$$, 'the directory read shows the new active member');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'RETURN-ID', 'Protected representation') returning id, full_name, member_number, status$$,
  '42501', null, 'a PostgREST write representation cannot read the protected primary key');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'WALK-1', 'Second submission')$$,
  '23505', null, 'repeated member number in the same gym is rejected');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000002', 'FOREIGN', 'Cross-gym attempt')$$,
  '42501', null, 'Gym A admin cannot insert into Gym B');
select throws_ok($$insert into public.members (gym_id, member_number, full_name) values
  ('e5100000-0000-4000-8000-000000000001', 'PARTIAL', 'Valid half'),
  ('e5100000-0000-4000-8000-000000000002', 'PARTIAL', 'Invalid half')$$,
  '42501', null, 'a mixed-tenant batch fails atomically');
select throws_ok($$insert into public.members (gym_id, member_number, full_name, status)
  values ('e5100000-0000-4000-8000-000000000001', 'STATUS', 'Status attempt', 'archived')$$,
  '42501', null, 'Gym Admin cannot explicitly set status');
select throws_ok($$insert into public.members (gym_id, member_number, full_name, user_id)
  values ('e5100000-0000-4000-8000-000000000001', 'LINK', 'Identity attempt', 'e5000000-0000-4000-8000-000000000004')$$,
  '42501', null, 'Gym Admin cannot link an existing user');
select throws_ok($$insert into public.members (gym_id, member_number, full_name, id)
  values ('e5100000-0000-4000-8000-000000000001', 'ID', 'ID attempt', 'e5200000-0000-4000-8000-000000000001')$$,
  '42501', null, 'Gym Admin cannot supply the generated ID');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'INVALID', '  ')$$,
  '23514', null, 'database rejects a blank full name');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', ' HAS-SPACES ', 'Untrimmed number')$$,
  '23514', null, 'database rejects a member number with surrounding spaces');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', repeat('n', 61), 'Long number')$$,
  '23514', null, 'database rejects member numbers over 60 characters');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'INVALID', repeat('n', 201))$$,
  '23514', null, 'database rejects names over 200 characters');
select throws_ok($$update public.members set full_name = 'Changed' where member_number = 'EXISTING'$$,
  '42501', null, 'Gym Admin cannot edit existing members');
select throws_ok($$delete from public.members where member_number = 'EXISTING'$$,
  '42501', null, 'Gym Admin cannot delete existing members');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'EXISTING', 'Overwritten')
  on conflict (gym_id, member_number) do update set full_name = excluded.full_name$$,
  '42501', null, 'Gym Admin cannot overwrite an existing member via upsert');

set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000002'::uuid, 'Gym B admin subject is correct');
select lives_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000002', 'WALK-1', 'Walk-in B')$$,
  'the same member number is allowed in a different gym');
select results_eq($$select full_name from public.members where member_number = 'WALK-1'$$,
  $$values ('Walk-in B'::text)$$, 'the new member remains visible only in the authorized gym');

set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000003","role":"authenticated","user_metadata":{"role":"gym_admin"}}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000003'::uuid, 'trainer subject is correct');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'TRAINER', 'Wrong role')$$,
  '42501', null, 'trainers cannot create members or elevate using metadata');

set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000004'::uuid, 'customer subject is correct');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'CUSTOMER', 'Wrong role')$$,
  '42501', null, 'customers cannot create members');

set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000005';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000005'::uuid, 'revoked subject is correct');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'REVOKED', 'Revoked attempt')$$,
  '42501', null, 'revoked Gym Admin cannot create members');

set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000006","role":"authenticated"}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000006'::uuid, 'suspended gym admin subject is correct');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000003', 'SUSPENDED', 'Suspended attempt')$$,
  '42501', null, 'Gym Admin cannot create members in a suspended gym');

set local request.jwt.claim.sub = 'e5000000-0000-4000-8000-000000000007';
set local "request.jwt.claims" = '{"sub":"e5000000-0000-4000-8000-000000000007","role":"authenticated","is_anonymous":true}';
select is(auth.uid(), 'e5000000-0000-4000-8000-000000000007'::uuid, 'anonymous Auth subject is correct');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'ANONYMOUS', 'Anonymous Auth attempt')$$,
  '42501', null, 'an unlinked anonymous Auth user cannot create members');

set local request.jwt.claim.sub = '';
set local "request.jwt.claims" = '{"role":"authenticated"}';
select is(auth.uid(), null::uuid, 'the missing subject is cleared');
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'UNAUTH', 'Missing subject')$$,
  '42501', null, 'a request without a subject cannot create members');

set local role anon;
set local request.jwt.claim.role = 'anon';
set local "request.jwt.claims" = '{"role":"anon"}';
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'GUEST', 'Guest attempt')$$,
  '42501', null, 'the anonymous database role cannot create members');

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';
select throws_ok($$insert into public.members (gym_id, member_number, full_name)
  values ('e5100000-0000-4000-8000-000000000001', 'SERVICE', 'Service attempt')$$,
  '42501', null, 'service role has no direct insert access');

reset role;
select results_eq($$select full_name, status, user_id from public.members where member_number = 'WALK-1' order by full_name$$,
  $$values ('Walk-in A'::text, 'active'::text, null::uuid), ('Walk-in B', 'active', null)$$,
  'both new members default to active with no linked user');
select is((select count(*) from public.members where gym_id in (
  'e5100000-0000-4000-8000-000000000001', 'e5100000-0000-4000-8000-000000000002', 'e5100000-0000-4000-8000-000000000003')),
  4::bigint, 'only the two intentional inserts persisted');
select results_eq($$select id, to_jsonb(members) from public.members where id in (select id from walk_in_originals) order by id$$,
  $$select id, record from walk_in_originals order by id$$, 'all existing member columns are unchanged');

select * from finish();
rollback;
