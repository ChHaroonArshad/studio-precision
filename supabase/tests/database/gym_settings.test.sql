begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;

select plan(81);

insert into auth.users (id, email) values
  ('f5000000-0000-4000-8000-000000000001', 'settings-admin-a@example.test'),
  ('f5000000-0000-4000-8000-000000000002', 'settings-admin-b@example.test'),
  ('f5000000-0000-4000-8000-000000000003', 'settings-trainer@example.test'),
  ('f5000000-0000-4000-8000-000000000004', 'settings-member@example.test'),
  ('f5000000-0000-4000-8000-000000000005', 'settings-revoked@example.test'),
  ('f5000000-0000-4000-8000-000000000006', 'settings-suspended@example.test');

insert into public.gyms (id, name, slug, status) values
  ('f5100000-0000-4000-8000-000000000001', 'Settings Gym A', 'settings-gym-a', 'active'),
  ('f5100000-0000-4000-8000-000000000002', 'Settings Gym B', 'settings-gym-b', 'active'),
  ('f5100000-0000-4000-8000-000000000003', 'Settings Gym C', 'settings-gym-c', 'suspended');

insert into public.gym_members (gym_id, user_id, role, status) values
  ('f5100000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001', 'gym_admin', 'active'),
  ('f5100000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-000000000002', 'gym_admin', 'active'),
  ('f5100000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000003', 'trainer', 'active'),
  ('f5100000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000004', 'member', 'active'),
  ('f5100000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000005', 'gym_admin', 'revoked'),
  ('f5100000-0000-4000-8000-000000000003', 'f5000000-0000-4000-8000-000000000006', 'gym_admin', 'active');

insert into public.gym_settings (gym_id, timezone, currency, opening_hours) values
  ('f5100000-0000-4000-8000-000000000002', 'Europe/London', 'GBP', '[null,null,null,null,null,null,null]'),
  ('f5100000-0000-4000-8000-000000000003', 'America/New_York', 'USD', '[null,null,null,null,null,null,null]');

select ok((select relrowsecurity from pg_class where oid = 'public.gym_settings'::regclass), 'settings have RLS enabled');
select ok((select not prosecdef and provolatile = 'v' and proconfig = array['search_path=""']
  from pg_proc where oid = 'public.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)'::regprocedure),
  'the exposed RPC is volatile security invoker with a fixed search path');
select ok((select prosecdef and provolatile = 'v' and proconfig = array['search_path=""']
    and proowner = 'studio_gym_settings_writer'::regrole
  from pg_proc where oid = 'studio_private.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)'::regprocedure),
  'the private definer belongs to the restricted settings writer');
select ok((select not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit or rolreplication)
  from pg_roles where rolname = 'studio_gym_settings_writer'),
  'the writer is an isolated non-login role with RLS enabled');
select ok(not pg_has_role('authenticated', 'studio_gym_settings_writer', 'SET')
  and not pg_has_role('anon', 'studio_gym_settings_writer', 'SET')
  and not pg_has_role('service_role', 'studio_gym_settings_writer', 'SET')
  and not pg_has_role('authenticator', 'studio_gym_settings_writer', 'SET')
  and not exists (select from pg_auth_members where member = current_user::regrole
    and roleid in ('studio_gym_settings_writer'::regrole, 'studio_tenant_policy_reader'::regrole)
    and (set_option or inherit_option)),
  'API roles cannot assume the writer and temporary migration privileges are removed');
select ok(not exists (select from pg_class where oid in ('public.gyms'::regclass, 'public.gym_settings'::regclass)
  and relowner = 'studio_gym_settings_writer'::regrole)
  and not has_schema_privilege('studio_gym_settings_writer', 'public', 'CREATE')
  and not has_schema_privilege('studio_gym_settings_writer', 'studio_private', 'CREATE')
  and not has_any_column_privilege('studio_gym_settings_writer', 'public.gym_members', 'SELECT, INSERT, UPDATE')
  and not has_any_column_privilege('studio_gym_settings_writer', 'public.members', 'SELECT, INSERT, UPDATE')
  and not has_any_column_privilege('studio_gym_settings_writer', 'public.profiles', 'SELECT, INSERT, UPDATE'),
  'the writer owns neither table, cannot create objects and cannot read or write other tenant records');
select ok(not exists (
  select from pg_proc as routine
  cross join lateral aclexplode(coalesce(routine.proacl, acldefault('f', routine.proowner))) as acl
  where routine.oid in ('public.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)'::regprocedure,
    'studio_private.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)'::regprocedure)
    and acl.privilege_type = 'EXECUTE' and acl.grantee not in (routine.proowner, 'authenticated'::regrole)
), 'both settings entry points revoke default and public execute grants');
select ok(has_function_privilege('authenticated', 'public.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)', 'EXECUTE WITH GRANT OPTION')
  and not has_function_privilege('authenticated', 'studio_private.valid_gym_opening_hours(jsonb)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'studio_private.is_gym_timezone(text)', 'EXECUTE'),
  'callers can use the RPC but cannot delegate it or invoke the private validators');
select is((select array_agg(column_name::text order by column_name collate pg_catalog."C")
  from information_schema.columns where table_schema = 'public' and table_name = 'gyms'
    and has_column_privilege('studio_gym_settings_writer', 'public.gyms', column_name, 'UPDATE')),
  array['name']::text[], 'only the display name is writable on gyms even for the private writer');
select is((select array_agg(column_name::text order by column_name collate pg_catalog."C")
  from information_schema.columns where table_schema = 'public' and table_name = 'gym_settings'
    and has_column_privilege('authenticated', 'public.gym_settings', column_name, 'SELECT')),
  array['currency','gym_id','opening_hours','timezone','updated_at']::text[], 'settings reads are limited to the explicit column projection');
select ok(not has_table_privilege('authenticated', 'public.gym_settings', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN')
  and not has_any_column_privilege('authenticated', 'public.gym_settings', 'SELECT WITH GRANT OPTION, INSERT, UPDATE, REFERENCES')
  and not has_any_column_privilege('authenticated', 'public.gyms', 'INSERT, UPDATE, REFERENCES'),
  'authenticated has no direct settings writes or delegated settings grants');
select ok(not has_any_column_privilege('anon', 'public.gym_settings', 'SELECT, INSERT, UPDATE')
  and not has_any_column_privilege('service_role', 'public.gym_settings', 'SELECT, INSERT, UPDATE')
  and not has_function_privilege('anon', 'public.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'studio_private.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)', 'EXECUTE')
  and not has_function_privilege('service_role', 'studio_private.save_gym_settings(uuid,text,text,text,jsonb,timestamptz)', 'EXECUTE'),
  'guest and service roles have no settings privileges');

set local role authenticated;
set local request.jwt.claim.role = 'authenticated';

set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'f5000000-0000-4000-8000-000000000001'::uuid, 'authenticated subject 1 is correct');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'new gym starts unconfigured and cannot read other gyms');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', '   ', 'UTC', 'USD', '[null,null,null,null,null,null,null]', null)$$,
  '42501', null, 'a name failure aborts the first save after the settings insert');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'a failed first save leaves no settings row');
select is((select name from public.gyms where id = 'f5100000-0000-4000-8000-000000000001'), 'Settings Gym A'::text, 'a failed first save preserves the original name');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Required timezone', null, 'USD', '[null,null,null,null,null,null,null]', null)$$,
  '23502', null, 'first save requires an explicit timezone');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Required currency', 'UTC', null, '[null,null,null,null,null,null,null]', null)$$,
  '23502', null, 'first save requires an explicit currency');
select is(public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null), true, 'Gym A admin can save settings for the first time');
select results_eq($$select timezone, currency, opening_hours from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'$$,
  $$values ('Asia/Karachi'::text, 'PKR'::text, '[["06:00","21:00"],null,null,null,null,null,null]'::jsonb)$$,
  'the read returns the persisted timezone currency and closed days');
select is((select name from public.gyms where id = 'f5100000-0000-4000-8000-000000000001'), 'Settings Gym A Updated'::text, 'the workspace display name is updated with settings');
select is(public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Stale first save', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null), false, 'a second first-save cannot overwrite an already configured gym');
select is(public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Stale edit', 'America/New_York', 'USD', '[null,null,null,null,null,null,null]', '2000-01-01 00:00:00+00'), false, 'an out-of-date form cannot overwrite current settings');
select results_eq($$with prior as materialized (
    select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'
  ), winner as materialized (
    select updated_at, public.save_gym_settings('f5100000-0000-4000-8000-000000000001',
      'Settings Gym A Revised', 'Europe/London', 'GBP', '[null,null,null,null,null,null,null]', updated_at) as saved
    from prior
  )
  select saved, case when saved then public.save_gym_settings('f5100000-0000-4000-8000-000000000001',
    'Stale editor', 'UTC', 'USD', '[null,null,null,null,null,null,null]', updated_at) end from winner$$,
  $$values (true, false)$$, 'only the first edit with a shared token saves even within the same SQL statement');
create temporary table before_failed_settings_save on commit drop as
  select timezone, currency, opening_hours, updated_at from public.gym_settings
  where gym_id = 'f5100000-0000-4000-8000-000000000001';
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', '   ', 'UTC', 'EUR', '[["06:00","21:00"],null,null,null,null,null,null]', (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$, '42501', null, 'an invalid name aborts the entire settings write');
select results_eq($$select timezone, currency, opening_hours, updated_at from public.gym_settings
    where gym_id = 'f5100000-0000-4000-8000-000000000001'$$,
  $$select timezone, currency, opening_hours, updated_at from pg_temp.before_failed_settings_save$$,
  'a failed name change rolls back every settings field and the edit token');
select is((select name from public.gyms where id = 'f5100000-0000-4000-8000-000000000001'), 'Settings Gym A Revised'::text, 'stale and failed edits preserve the successful name');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000002', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'the RPC denies cross-gym writes');
select throws_ok($$select studio_private.save_gym_settings('f5100000-0000-4000-8000-000000000002', 'Bypass attempt',
  'UTC', 'USD', '[null,null,null,null,null,null,null]', null)$$, '42501', null, 'the private definer also denies cross-gym calls');
select throws_ok($$update public.gym_settings set currency = 'EUR' where gym_id = 'f5100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'direct edits cannot bypass the stale-form check even in the caller gym');
select throws_ok($$update public.gyms set name = 'Direct name' where id = 'f5100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'direct name writes cannot bypass the atomic RPC even in the caller gym');
select throws_ok($$insert into public.gym_settings (gym_id, timezone, currency, opening_hours) values ('f5100000-0000-4000-8000-000000000001', 'UTC', 'USD', '[null,null,null,null,null,null,null]')$$,
  '42501', null, 'direct inserts are denied even in the caller gym');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'Mars/Olympus', 'GBP', '[null,null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects unknown timezone through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', '+05:00', 'GBP', '[null,null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects fixed offset through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'ZZZ', '[null,null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects unknown currency through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'XTS', '[null,null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects ISO test currency through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'GBP', '{"monday":null}',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects non-array hours through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'GBP', '[null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects incomplete week through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'GBP', '[["22:00","06:00"],null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects overnight hours through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'GBP', '[[["06:00","09:00"],["14:00","21:00"]],null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects split shifts through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'GBP', '[["06:00","24:00"],null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects out of range times through the RPC');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Invalid replacement', 'UTC', 'GBP', '[["06:00","06:00"],null,null,null,null,null,null]',
    (select updated_at from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'))$$,
  '23514', null, 'database rejects zero-length interval through the RPC');
select throws_ok($$update public.gyms set slug = 'replacement' where id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot update gyms.slug');
select throws_ok($$update public.gyms set status = 'suspended' where id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot update gyms.status');
select throws_ok($$update public.gyms set id = 'f5100000-0000-4000-8000-000000000003' where id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot update gyms.id');
select throws_ok($$update public.gyms set updated_at = now() where id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot update gyms.updated_at');
select throws_ok($$update public.gym_settings set gym_id = 'f5100000-0000-4000-8000-000000000002' where gym_id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot change settings identity');
select throws_ok($$update public.gym_settings set updated_at = now() where gym_id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot set the edit token');
select throws_ok($$delete from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'ordinary admin cannot delete settings');
select throws_ok($$update public.gym_members set role = 'gym_admin' where gym_id = 'f5100000-0000-4000-8000-000000000001'$$, '42501', null, 'role assignments stay outside settings access');

set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(auth.uid(), 'f5000000-0000-4000-8000-000000000002'::uuid, 'authenticated subject 2 is correct');
select results_eq($$select currency from public.gym_settings order by gym_id$$, $$values ('GBP'::text)$$, 'Gym B admin sees only Gym B preferences');
select is((select name from public.gyms where id = 'f5100000-0000-4000-8000-000000000002'), 'Settings Gym B'::text, 'failed cross-gym writes preserve the original Gym B name');

set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(auth.uid(), 'f5000000-0000-4000-8000-000000000003'::uuid, 'authenticated subject 3 is correct');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'trainer cannot read settings');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'trainer cannot call the write RPC');
select throws_ok($$update public.gyms set name = 'Attempted name' where id = 'f5100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'trainer cannot update the name directly');

set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'f5000000-0000-4000-8000-000000000004'::uuid, 'authenticated subject 4 is correct');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'member cannot read settings');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'member cannot call the write RPC');
select throws_ok($$update public.gyms set name = 'Attempted name' where id = 'f5100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'member cannot update the name directly');

set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000005';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(auth.uid(), 'f5000000-0000-4000-8000-000000000005'::uuid, 'authenticated subject 5 is correct');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'revoked admin cannot read settings');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'revoked admin cannot call the write RPC');
select throws_ok($$update public.gyms set name = 'Attempted name' where id = 'f5100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'revoked admin cannot update the name directly');

set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000006","role":"authenticated"}';
select is(auth.uid(), 'f5000000-0000-4000-8000-000000000006'::uuid, 'authenticated subject 6 is correct');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'suspended gym admin cannot read settings');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000003', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'suspended gym admin cannot call the write RPC');
select throws_ok($$update public.gyms set name = 'Attempted name' where id = 'f5100000-0000-4000-8000-000000000003'$$,
  '42501', null, 'suspended gym admin cannot update the name directly');

set local request.jwt.claim.sub = '';
set local "request.jwt.claims" = '{"role":"authenticated"}';
select ok(auth.uid() is null, 'the missing JWT subject is null');
select is((select count(gym_id) from public.gym_settings), 0::bigint, 'authenticated with no user ID cannot read settings');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'authenticated with no user ID cannot save settings');
set local role anon;
select throws_ok($$select timezone from public.gym_settings$$, '42501', null, 'anon cannot select settings');
select throws_ok($$select public.save_gym_settings('f5100000-0000-4000-8000-000000000001', 'Settings Gym A Updated', 'Asia/Karachi', 'PKR', '[["06:00","21:00"],null,null,null,null,null,null]', null)$$, '42501', null, 'anon cannot execute settings RPC');

reset role;
select is((select name from public.gyms where id = 'f5100000-0000-4000-8000-000000000001'), 'Settings Gym A Revised'::text, 'rejected writes preserve the last valid display name');
select is((select currency from public.gym_settings where gym_id = 'f5100000-0000-4000-8000-000000000003'), 'USD'::text, 'rejected writes preserve the suspended gym settings');

-- Exercise the private writer's RLS independently of the RPC's entry check.
-- This role assumption is confined to the rollback-only test transaction.
grant studio_gym_settings_writer to current_user with inherit false, set true;
set local role studio_gym_settings_writer;
set local request.jwt.claim.sub = 'f5000000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"f5000000-0000-4000-8000-000000000001","role":"authenticated"}';
select set_config('studio_test.settings_visible_gyms', coalesce(string_agg(gym_id::text, ',' order by gym_id), ''), true)
  from public.gym_settings;
with changed as (
  update public.gym_settings set currency = 'EUR' where gym_id = 'f5100000-0000-4000-8000-000000000002' returning 1
)
select set_config('studio_test.settings_cross_gym_updates', count(*)::text, true) from changed;
with changed as (
  update public.gyms set name = 'Cross-gym name' where id = 'f5100000-0000-4000-8000-000000000002' returning 1
)
select set_config('studio_test.settings_cross_gym_renames', count(*)::text, true) from changed;
do $writer_insert_test$
begin
  perform set_config('studio_test.settings_cross_gym_insert', 'allowed', true);
  begin
    insert into public.gym_settings (gym_id, timezone, currency, opening_hours)
      values ('f5100000-0000-4000-8000-000000000002', 'UTC', 'USD', '[null,null,null,null,null,null,null]');
  exception when insufficient_privilege then
    perform set_config('studio_test.settings_cross_gym_insert', SQLSTATE, true);
  end;
end;
$writer_insert_test$;
reset role;
select is(current_setting('studio_test.settings_visible_gyms'), 'f5100000-0000-4000-8000-000000000001', 'writer RLS limits reads to the admin gym');
select is(current_setting('studio_test.settings_cross_gym_updates'), '0', 'writer RLS blocks direct cross-gym settings updates');
select is(current_setting('studio_test.settings_cross_gym_renames'), '0', 'writer RLS blocks direct cross-gym name updates');
select is(current_setting('studio_test.settings_cross_gym_insert'), '42501', 'writer RLS blocks direct cross-gym inserts');

select * from finish();
rollback;
