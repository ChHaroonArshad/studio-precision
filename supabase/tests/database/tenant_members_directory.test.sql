begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;

select plan(31);

-- Rehearse the read-only directory before member creation is enabled.
revoke insert (gym_id, member_number, full_name) on table public.members from authenticated;
revoke select (id, created_at, updated_at), update (full_name) on table public.members from authenticated;

-- Fixtures are synthetic and roll back. Run after the directory grant migration.
insert into auth.users (id, email) values
  ('e4000000-0000-4000-8000-000000000001', 'directory-admin-a@example.test'),
  ('e4000000-0000-4000-8000-000000000002', 'directory-admin-b@example.test'),
  ('e4000000-0000-4000-8000-000000000003', 'directory-trainer@example.test'),
  ('e4000000-0000-4000-8000-000000000004', 'directory-member@example.test'),
  ('e4000000-0000-4000-8000-000000000005', 'directory-revoked@example.test'),
  ('e4000000-0000-4000-8000-000000000006', 'directory-suspended@example.test'),
  ('e4000000-0000-4000-8000-000000000007', 'directory-anonymous@example.test');

insert into public.gyms (id, name, slug, status) values
  ('e4100000-0000-4000-8000-000000000001', 'Directory Gym A', 'directory-gym-a', 'active'),
  ('e4100000-0000-4000-8000-000000000002', 'Directory Gym B', 'directory-gym-b', 'active'),
  ('e4100000-0000-4000-8000-000000000003', 'Directory Gym C', 'directory-gym-c', 'suspended');

insert into public.gym_members (gym_id, user_id, role, status) values
  ('e4100000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000001', 'gym_admin', 'active'),
  ('e4100000-0000-4000-8000-000000000002', 'e4000000-0000-4000-8000-000000000002', 'gym_admin', 'active'),
  ('e4100000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000003', 'trainer', 'active'),
  ('e4100000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000004', 'member', 'active'),
  ('e4100000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000005', 'gym_admin', 'revoked'),
  ('e4100000-0000-4000-8000-000000000003', 'e4000000-0000-4000-8000-000000000006', 'gym_admin', 'active');

insert into public.members (gym_id, user_id, member_number, full_name, status) values
  ('e4100000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000004', 'A-001', 'Alex (QA)*', 'active'),
  ('e4100000-0000-4000-8000-000000000001', null, 'A-002', 'Alex (QA)*', 'active'),
  ('e4100000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000004', 'A-003', 'Archived record', 'archived'),
  ('e4100000-0000-4000-8000-000000000002', null, 'A-001', 'Gym B only', 'active'),
  ('e4100000-0000-4000-8000-000000000003', null, 'A-001', 'Suspended gym only', 'active');

select is(
  (select array_agg(column_name::text collate pg_catalog."default" order by column_name)
   from information_schema.columns
   where table_schema = 'public' and table_name = 'members'
     and has_column_privilege('authenticated', 'public.members', column_name, 'SELECT')),
  array['full_name', 'gym_id', 'member_number', 'status']::text[],
  'authenticated has exactly the four intended member columns'
);
select ok(
  not has_table_privilege('authenticated', 'public.members', 'SELECT, DELETE, TRUNCATE, TRIGGER, MAINTAIN')
    and not has_any_column_privilege('authenticated', 'public.members', 'INSERT, UPDATE, REFERENCES, SELECT WITH GRANT OPTION'),
  'no table-wide SELECT, write, maintenance or grant options'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.members'::regclass),
  'the members table enforces RLS'
);
select ok(
  not has_any_column_privilege('anon', 'public.members', 'SELECT')
    and not has_any_column_privilege('service_role', 'public.members', 'SELECT'),
  'anon and service_role have no direct read permissions'
);

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000001'::uuid, 'Gym A admin subject is correct');
select results_eq(
  $$select full_name, member_number, status from public.members
    where gym_id = 'e4100000-0000-4000-8000-000000000001' order by full_name,member_number$$,
  $$values ('Alex (QA)*'::text, 'A-001'::text, 'active'::text), ('Alex (QA)*', 'A-002', 'active'),
    ('Archived record', 'A-003', 'archived')$$,
  'the exact directory query returns only the gym roster in stable order'
);
select is((select count(member_number) from public.members where status = 'active'), 2::bigint, 'active filter is scoped');
select is((select count(member_number) from public.members where status = 'archived'), 1::bigint, 'archived filter is scoped');
select results_eq(
  $$select member_number from public.members where full_name ~* '\(qa\)\*' order by member_number$$,
  $$values ('A-001'::text), ('A-002')$$, 'a case-insensitive literal name search respects punctuation'
);
select results_eq(
  $$select member_number from public.members where member_number ~* 'a-002'$$,
  $$values ('A-002'::text)$$, 'member-number search resolves the authorized row'
);
select is((select count(member_number) from public.members where gym_id = 'e4100000-0000-4000-8000-000000000002'),
  0::bigint, 'Gym A cannot read Gym B even with its exact ID');
select throws_ok($$select * from public.members$$, '42501', null, 'wildcard SELECT is denied');
select throws_ok($$select user_id from public.members$$, '42501', null, 'linked Auth IDs cannot be read from members');
select throws_ok($$update public.members set status = 'archived'$$, '42501', null, 'Gym Admin cannot archive rows through this grant');

set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000002'::uuid, 'Gym B admin subject is correct');
select results_eq(
  $$select full_name from public.members$$, $$values ('Gym B only'::text)$$,
  'Gym B admin can read their own row and sees none from Gym A'
);

set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000003","role":"authenticated","user_metadata":{"role":"gym_admin"}}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000003'::uuid, 'trainer subject is correct');
select is((select count(member_number) from public.members), 0::bigint, 'trainers cannot read member records or elevate with metadata');

set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000004'::uuid, 'member subject is correct');
select results_eq(
  $$select member_number, status from public.members$$, $$values ('A-001'::text, 'active'::text)$$,
  'the existing customer policy exposes only their own linked active record'
);
select is((select count(member_number) from public.members where gym_id = 'e4100000-0000-4000-8000-000000000002'),
  0::bigint, 'a linked member cannot read another gym');

set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000005';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000005'::uuid, 'revoked admin subject is correct');
select is((select count(member_number) from public.members), 0::bigint, 'revoked membership cannot read member records');

set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000006","role":"authenticated"}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000006'::uuid, 'suspended gym admin subject is correct');
select is((select count(member_number) from public.members), 0::bigint, 'suspended gym membership cannot read member records');

set local request.jwt.claim.sub = 'e4000000-0000-4000-8000-000000000007';
set local "request.jwt.claims" = '{"sub":"e4000000-0000-4000-8000-000000000007","role":"authenticated","is_anonymous":true}';
select is(auth.uid(), 'e4000000-0000-4000-8000-000000000007'::uuid, 'unlinked anonymous Auth subject is correct');
select is((select count(member_number) from public.members), 0::bigint, 'unlinked anonymous Auth sees no members');

set local request.jwt.claim.sub = '';
set local "request.jwt.claims" = '{"role":"authenticated"}';
select is(auth.uid(), null::uuid, 'missing subject is cleared');
select is((select count(member_number) from public.members), 0::bigint, 'a missing subject sees no members');

set local role anon;
set local request.jwt.claim.role = 'anon';
set local "request.jwt.claims" = '{"role":"anon"}';
select throws_ok($$select full_name from public.members$$, '42501', null, 'guest cannot read member names');

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';
select throws_ok($$select full_name from public.members$$, '42501', null, 'service role has no direct directory access');

reset role;
select * from finish();
rollback;
