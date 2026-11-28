begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;

select plan(89);

-- All fixtures run in this transaction on an isolated test database.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin-a@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'admin-b@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'dual-admin@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'customer-a@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000005', 'customer-b@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000006', 'trainer-a@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000007', 'outsider@example.test'),
  ('aaaaaaaa-0000-4000-8000-000000000008', 'customer-a-peer@example.test');

insert into public.gyms (id, name, slug, status) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'Gym A', 'rls-fixture-gym-a', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'Gym B', 'rls-fixture-gym-b', 'active');

insert into public.profiles (id, full_name) values
  ('aaaaaaaa-0000-4000-8000-000000000004', 'Customer A'),
  ('aaaaaaaa-0000-4000-8000-000000000005', 'Customer B'),
  ('aaaaaaaa-0000-4000-8000-000000000008', 'Customer A Peer');

insert into public.gym_members (gym_id, user_id, role, status) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'gym_admin', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', 'gym_admin', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'gym_admin', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000003', 'gym_admin', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'member', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000005', 'member', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'trainer', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'member', 'active');

insert into public.members (gym_id, user_id, member_number, full_name, status) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', '001', 'Customer A', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000001', null, '002', 'Archived A', 'archived'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000005', '001', 'Customer B', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', '004', 'Customer A Peer', 'active');

create temporary table tenant_foundation_member_before on commit drop as
select member_row.gym_id, pg_catalog.to_jsonb(member_row) as row_data
from public.members as member_row
where member_row.member_number = '001';

select is(
  (select count(*) from pg_catalog.pg_class
    where oid in ('public.gyms'::regclass, 'public.profiles'::regclass,
      'public.gym_members'::regclass, 'public.members'::regclass) and relrowsecurity),
  4::bigint, 'RLS is enabled on all four tables'
);

select ok(
  (select p.prosecdef and 'search_path=""' = any (p.proconfig)
    and r.rolname = 'studio_tenant_policy_reader'
    and not r.rolcanlogin and not r.rolsuper and not r.rolbypassrls
    and not r.rolcreaterole and not r.rolcreatedb
    from pg_catalog.pg_proc p join pg_catalog.pg_roles r on r.oid = p.proowner
    where p.oid = 'studio_private.has_active_gym_access(uuid,text)'::regprocedure),
  'membership helper has a restricted SECURITY DEFINER owner'
);

select ok(
  (select p.prosecdef and p.pronargs = 0 and 'search_path=""' = any (p.proconfig)
    from pg_catalog.pg_proc p where p.oid = 'studio_private.request_user_id()'::regprocedure)
    and pg_catalog.has_function_privilege('studio_tenant_policy_reader', 'studio_private.request_user_id()', 'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated', 'studio_private.request_user_id()', 'EXECUTE')
    and not pg_catalog.has_function_privilege('anon', 'studio_private.request_user_id()', 'EXECUTE')
    and not pg_catalog.has_function_privilege('service_role', 'studio_private.request_user_id()', 'EXECUTE'),
  'Auth identity adapter has a fixed path and is callable only by the helper role and its owner'
);

select ok(
  not pg_catalog.pg_has_role('authenticated', 'studio_tenant_policy_reader', 'MEMBER')
    and not pg_catalog.pg_has_role('anon', 'studio_tenant_policy_reader', 'MEMBER')
    and not pg_catalog.pg_has_role('service_role', 'studio_tenant_policy_reader', 'MEMBER')
    and not pg_catalog.pg_has_role('authenticator', 'studio_tenant_policy_reader', 'MEMBER')
    and not pg_catalog.has_any_column_privilege('studio_tenant_policy_reader', 'public.members', 'SELECT')
    and not pg_catalog.has_function_privilege('service_role', 'studio_private.has_active_gym_access(uuid,text)', 'EXECUTE')
    and not pg_catalog.has_function_privilege('anon', 'studio_private.has_active_gym_access(uuid,text)', 'EXECUTE'),
  'application roles cannot assume the helper role and helper privileges are limited'
);

select ok(not exists (
  select 1 from (values ('authenticated'), ('anon'), ('authenticator'), ('service_role')) as roles(name)
  where pg_catalog.pg_has_role('studio_tenant_policy_reader', roles.name, 'MEMBER')
), 'helper role cannot inherit or assume application roles in the reverse direction');

select ok(not exists (
  select 1 from (values ('public'), ('studio_private')) as schemas(name)
  where not pg_catalog.has_schema_privilege('studio_tenant_policy_reader', schemas.name, 'USAGE')
    or pg_catalog.has_schema_privilege('studio_tenant_policy_reader', schemas.name, 'CREATE')
), 'helper role has effective schema USAGE without CREATE');

select ok(not exists (
  select 1 from (values ('public.gyms'), ('public.profiles'), ('public.gym_members'), ('public.members')) as tables(name)
  where pg_catalog.has_any_column_privilege('service_role', tables.name, 'SELECT, INSERT, UPDATE, REFERENCES')
    or pg_catalog.has_table_privilege('service_role', tables.name, 'DELETE, TRUNCATE, TRIGGER')
), 'default grants give service_role no direct access to foundation tables');

-- Exercise the foundation-only baseline even when run after the portal migration.
-- Remove only the reviewed read grants. Any broader grant still fails the check below.
revoke select (gym_id, user_id, role, status) on table public.gym_members from authenticated;
revoke select (id, name, status) on table public.gyms from authenticated;
revoke select (gym_id, full_name, member_number, status) on table public.members from authenticated;
revoke insert (gym_id, member_number, full_name) on table public.members from authenticated;
revoke select (id, created_at, updated_at), update (full_name) on table public.members from authenticated;

select ok(not exists (
  select 1 from (values ('authenticated'), ('anon')) as roles(name)
  cross join (values ('public.gyms'), ('public.profiles'), ('public.gym_members'), ('public.members')) as tables(name)
  where pg_catalog.has_any_column_privilege(roles.name, tables.name, 'SELECT, INSERT, UPDATE, REFERENCES')
    or pg_catalog.has_table_privilege(roles.name, tables.name, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
), 'foundation alone gives application roles no effective table or column grants');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select id from public.members$$, '42501', null, 'an existing gym admin is denied before application grants');
reset role;

-- Rehearse the documented future grants only inside this rollback-only test.
grant select (id, name, slug, status) on table public.gyms to authenticated;
grant select (id, full_name, phone, created_at, updated_at) on table public.profiles to authenticated;
grant update (full_name, phone) on table public.profiles to authenticated;
grant select (id, gym_id, user_id, role, status, created_at, updated_at)
  on table public.gym_members to authenticated;
grant select (id, gym_id, user_id, member_number, full_name, status, created_at, updated_at)
  on table public.members to authenticated;
grant insert (gym_id, member_number, full_name) on table public.members to authenticated;
grant update (full_name) on table public.members to authenticated;

select throws_ok($$
  insert into public.members (gym_id, user_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000005', 'bad-fk', 'Invalid link')
$$, '23503', null, 'composite FK rejects linking a Gym B login to a Gym A record');

select throws_ok($$
  update public.gym_members set role = 'super_admin'
  where user_id = 'aaaaaaaa-0000-4000-8000-000000000001'
$$, '23514', null, 'platform roles cannot be stored in gym memberships');

select throws_ok($$
  update public.gyms set status = 'unknown' where slug = 'rls-fixture-gym-a'
$$, '23514', null, 'invalid gym status is rejected');

select throws_ok($$
  update public.gym_members set status = 'unknown' where role = 'trainer'
$$, '23514', null, 'invalid gym membership status is rejected');

select throws_ok($$
  update public.members set status = 'unknown' where full_name = 'Customer A'
$$, '23514', null, 'invalid customer status is rejected');

select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', '001', 'Duplicate')
$$, '23505', null, 'member numbers are unique within a gym');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'Gym A admin claim resolves to the expected user');

select results_eq(
  $$select name from public.gyms order by name$$,
  $$values ('Gym A'::text)$$, 'Gym A admin can see only Gym A'
);
select is((select count(id) from public.gym_members), 5::bigint, 'Gym A admin can read own roster without recursion');
select is((select count(id) from public.members), 3::bigint, 'Gym A admin sees own tenant records, including archived');
select lives_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', '003', 'Walk-in A')
$$, 'Gym A admin can add a walk-in');
select ok(
  exists (select 1 from public.members where member_number = '003' and user_id is null and status = 'active'),
  'walk-in identity and status are safe defaults'
);
with changed as (
  update public.members set full_name = 'Walk-in A edited' where member_number = '003' returning id
)
select is((select count(*) from changed), 1::bigint, 'Gym A admin can update an approved field');
with changed as (
  update public.members set full_name = 'Changed from A'
  where gym_id = 'bbbbbbbb-0000-4000-8000-000000000002' returning id
)
select is((select count(*) from changed), 0::bigint, 'Gym A admin cannot update Gym B rows');
select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000002', 'blocked-a', 'Wrong gym')
$$, '42501', null, 'Gym A admin cannot insert into Gym B');
with changed as (
  update public.members set full_name = 'Edited archived record' where member_number = '002' returning id
)
select is((select count(*) from changed), 0::bigint, 'archived records cannot be updated by Gym Admin');
select throws_ok(
  $$delete from public.members where member_number = '003'$$,
  '42501', null, 'Gym Admin cannot delete a member'
);
select throws_ok(
  $$update public.members set status = 'archived' where member_number = '003'$$,
  '42501', null, 'Gym Admin cannot archive a record through ordinary UPDATE'
);
select throws_ok(
  $$update public.gym_members set role = 'gym_admin' where role = 'trainer'$$,
  '42501', null, 'Gym Admin cannot promote a trainer in their own gym'
);
select throws_ok(
  $$update public.gym_members set status = 'revoked' where role = 'trainer'$$,
  '42501', null, 'Gym Admin cannot revoke a roster entry through ordinary UPDATE'
);
select throws_ok(
  $$update public.members set id = id where member_number = '003'$$,
  '42501', null, 'Gym Admin cannot write the customer record ID'
);
select throws_ok(
  $$update public.members set member_number = '005' where member_number = '003'$$,
  '42501', null, 'Gym Admin cannot change the assigned member number'
);
select throws_ok(
  $$update public.profiles set id = id where full_name = 'Customer A'$$,
  '42501', null, 'Gym Admin has no write grant on global profile identity'
);
select throws_ok(
  $$insert into public.gyms (name, slug, status) values ('Unauthorized', 'rls-unauthorized', 'active')$$,
  '42501', null, 'Gym Admin cannot provision a tenant through the API role'
);

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000002'::uuid, 'Gym B admin claim resolves to the expected user');

select results_eq(
  $$select full_name from public.members order by full_name$$,
  $$values ('Customer B'::text)$$, 'Gym B admin sees only Gym B records'
);
with changed as (
  update public.members set full_name = 'Changed from B'
  where gym_id = 'bbbbbbbb-0000-4000-8000-000000000001' returning id
)
select is((select count(*) from changed), 0::bigint, 'Gym B admin cannot update Gym A rows');
select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'blocked-b', 'Wrong gym')
$$, '42501', null, 'Gym B admin cannot insert into Gym A');

reset role;
select is(
  (select pg_catalog.to_jsonb(member_row) from public.members as member_row
    where gym_id = 'bbbbbbbb-0000-4000-8000-000000000001' and member_number = '001'),
  (select row_data from pg_temp.tenant_foundation_member_before where gym_id = 'bbbbbbbb-0000-4000-8000-000000000001'),
  'Gym A original row is unchanged after the rejected cross-gym update'
);
select is(
  (select pg_catalog.to_jsonb(member_row) from public.members as member_row
    where gym_id = 'bbbbbbbb-0000-4000-8000-000000000002' and member_number = '001'),
  (select row_data from pg_temp.tenant_foundation_member_before where gym_id = 'bbbbbbbb-0000-4000-8000-000000000002'),
  'Gym B original row is unchanged after the rejected cross-gym update'
);
set local role authenticated;

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000003'::uuid, 'dual-gym admin claim resolves to the expected user');

select is((select count(id) from public.gyms), 2::bigint, 'dual-gym admin can see both authorized gyms');
select throws_ok($$
  update public.members set gym_id = 'bbbbbbbb-0000-4000-8000-000000000002' where member_number = '003'
$$, '42501', null, 'dual-gym admin cannot move customer records between gyms');
select throws_ok($$
  update public.members set user_id = 'aaaaaaaa-0000-4000-8000-000000000004' where member_number = '003'
$$, '42501', null, 'Gym Admin cannot link customer identities through ordinary UPDATE');
select throws_ok($$
  insert into public.members (gym_id, user_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'blocked-link', 'Invalid')
$$, '42501', null, 'Gym Admin cannot supply an identity link on INSERT');
select throws_ok(
  $$update public.gym_members set gym_id = 'bbbbbbbb-0000-4000-8000-000000000002' where role = 'trainer'$$,
  '42501', null, 'dual-gym admin cannot move a membership to another tenant'
);

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000004'::uuid, 'Gym A customer claim resolves to the expected user');

select results_eq(
  $$select full_name from public.members order by full_name$$,
  $$values ('Customer A'::text)$$, 'customer sees their record and cannot read an active peer in the same gym'
);
select is((select count(id) from public.gym_members), 1::bigint, 'customer can read their own membership without recursion');
select is((select count(id) from public.profiles), 1::bigint, 'customer cannot read another global profile');
with changed as (
  update public.profiles set phone = '555-0100' where id = (select auth.uid()) returning id
)
select is((select count(*) from changed), 1::bigint, 'customer can update their own approved profile field');
with changed as (
  update public.members set full_name = 'Customer wrote this' returning id
)
select is((select count(*) from changed), 0::bigint, 'customer cannot update the linked operational member record');
select throws_ok(
  $$update public.gym_members set role = 'gym_admin' where user_id = (select auth.uid())$$,
  '42501', null, 'customer cannot promote their own gym role'
);
select throws_ok(
  $$insert into public.gym_members (gym_id, user_id, role, status)
    values ('bbbbbbbb-0000-4000-8000-000000000002', (select auth.uid()), 'gym_admin', 'active')$$,
  '42501', null, 'customer cannot grant themselves a membership'
);

reset role;
update public.members set status = 'archived'
where gym_id = 'bbbbbbbb-0000-4000-8000-000000000001' and member_number = '001';
set local role authenticated;
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000004'::uuid, 'customer identity is retained after the archive');
select is((select count(id) from public.members), 0::bigint, 'archived linked member record is no longer visible to customer');

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000006'::uuid, 'trainer claim resolves to the expected user');
select is((select count(id) from public.members), 0::bigint, 'trainer has no customer record access');

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000007';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","app_metadata":{"role":"super_admin"}}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000007'::uuid, 'platform metadata fixture claim resolves to the expected user');
select is((select count(id) from public.members), 0::bigint, 'platform-looking JWT metadata confers no customer access');

set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","is_anonymous":true}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000007'::uuid, 'anonymous Auth fixture uses an authenticated identity');
select ok(
  not exists (select id from public.gyms) and not exists (select id from public.gym_members)
    and not exists (select id from public.members) and not exists (select id from public.profiles),
  'unprovisioned anonymous Auth identity sees neither tenants nor profiles'
);

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000008';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000008'::uuid, 'peer customer identity before revocation');
select results_eq(
  $$select full_name from public.members order by full_name$$,
  $$values ('Customer A Peer'::text)$$, 'peer sees only their own operational record before revocation'
);
reset role;
update public.gym_members set status = 'revoked'
where gym_id = 'bbbbbbbb-0000-4000-8000-000000000001' and user_id = 'aaaaaaaa-0000-4000-8000-000000000008';
set local role authenticated;
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000008'::uuid, 'peer customer identity is retained after revocation');
select ok(
  not exists (select id from public.gyms) and not exists (select id from public.gym_members)
    and not exists (select id from public.members),
  'revoked customer loses tenant access while their linked record and gym remain active'
);
select results_eq(
  $$select id from public.profiles order by id$$,
  $$values ('aaaaaaaa-0000-4000-8000-000000000008'::uuid)$$, 'revoked customer can still read their own global profile'
);

-- Retain the same authenticated claim across a membership revocation.
set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'Gym A admin identity before revocation');
reset role;
update public.gym_members set status = 'revoked'
where gym_id = 'bbbbbbbb-0000-4000-8000-000000000001' and user_id = 'aaaaaaaa-0000-4000-8000-000000000001';
set local role authenticated;
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'Gym A admin identity is retained after revocation');
select is((select count(id) from public.members), 0::bigint, 'revoked admin loses access with the same identity');
select is((select count(id) from public.gym_members), 0::bigint, 'revoked admin cannot read the roster or own revoked row');
select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'blocked-revoked', 'Revoked admin')
$$, '42501', null, 'revoked admin cannot write using the same identity');

reset role;
update public.gyms set status = 'suspended' where slug = 'rls-fixture-gym-a';
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000003'::uuid, 'dual-gym admin identity during suspension');
select results_eq(
  $$select name from public.gyms order by name$$,
  $$values ('Gym B'::text)$$, 'suspension hides Gym A and preserves unrelated Gym B access'
);
select results_eq(
  $$select full_name from public.members order by full_name$$,
  $$values ('Customer B'::text)$$, 'suspension hides Gym A customer records from the dual-gym admin'
);
select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000001', 'blocked-suspended', 'Suspended gym')
$$, '42501', null, 'suspension blocks writes even for an active gym admin');

set local request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'aaaaaaaa-0000-4000-8000-000000000004'::uuid, 'Gym A customer identity during suspension');
select is((select count(id) from public.gyms), 0::bigint, 'Gym A customer cannot read the suspended gym');
select results_eq(
  $$select id from public.profiles order by id$$,
  $$values ('aaaaaaaa-0000-4000-8000-000000000004'::uuid)$$, 'suspended gym user can still read only their global profile'
);
with changed as (
  update public.profiles set phone = '555-0101' where id = auth.uid() returning id
)
select is((select count(*) from changed), 1::bigint, 'suspended gym user can still edit an approved global profile field');

set local request.jwt.claim.sub = '';
set local "request.jwt.claims" = '{"role":"authenticated"}';
select is(auth.uid(), null::uuid, 'authenticated role with no subject resolves to no identity');
select ok(
  not exists (select id from public.gyms) and not exists (select id from public.gym_members)
    and not exists (select id from public.members) and not exists (select id from public.profiles),
  'authenticated role with no subject cannot read any foundation rows'
);
select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000002', 'blocked-no-subject', 'Denied')
$$, '42501', null, 'authenticated role with no subject cannot write tenant rows');

set local request.jwt.claim.role = 'anon';
set local "request.jwt.claims" = '{"role":"anon"}';
set local role anon;
select is(auth.uid(), null::uuid, 'anonymous requests do not carry a stale authenticated identity');
select throws_ok($$select id from public.gyms$$, '42501', null, 'anonymous caller has no gyms grant');
select throws_ok($$select id from public.profiles$$, '42501', null, 'anonymous caller has no profiles grant');
select throws_ok($$select id from public.gym_members$$, '42501', null, 'anonymous caller has no roster grant');
select throws_ok($$select id from public.members$$, '42501', null, 'anonymous caller has no members grant');

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';
select throws_ok($$select id from public.members$$, '42501', null, 'service_role cannot directly read private customer rows');
select throws_ok($$
  insert into public.members (gym_id, member_number, full_name)
  values ('bbbbbbbb-0000-4000-8000-000000000002', 'blocked-service', 'Denied')
$$, '42501', null, 'service_role cannot provision customer rows directly');

reset role;
select * from finish();
rollback;
