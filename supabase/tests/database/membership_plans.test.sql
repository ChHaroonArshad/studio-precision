begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;
select plan(86);

insert into auth.users (id,email) values
  ('f6100000-0000-4000-8000-000000000001','plan-admin-a@example.test'),
  ('f6100000-0000-4000-8000-000000000002','plan-admin-b@example.test'),
  ('f6100000-0000-4000-8000-000000000003','plan-trainer@example.test'),
  ('f6100000-0000-4000-8000-000000000004','plan-member@example.test'),
  ('f6100000-0000-4000-8000-000000000005','plan-revoked@example.test'),
  ('f6100000-0000-4000-8000-000000000006','plan-suspended@example.test'),
  ('f6100000-0000-4000-8000-000000000007','plan-unconfigured@example.test');

insert into public.gyms (id, name, slug, status) values
  ('f6200000-0000-4000-8000-000000000001','Plan Gym 1','plan-gym-1','active'),
  ('f6200000-0000-4000-8000-000000000002','Plan Gym 2','plan-gym-2','active'),
  ('f6200000-0000-4000-8000-000000000003','Plan Gym 3','plan-gym-3','suspended'),
  ('f6200000-0000-4000-8000-000000000004','Plan Gym 4','plan-gym-4','active'),
  ('f6200000-0000-4000-8000-000000000005','Plan Gym 5','plan-gym-5','active');

insert into public.gym_members (gym_id,user_id,role,status) values
  ('f6200000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000001','gym_admin','active'),
  ('f6200000-0000-4000-8000-000000000002','f6100000-0000-4000-8000-000000000002','gym_admin','active'),
  ('f6200000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000003','trainer','active'),
  ('f6200000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000004','member','active'),
  ('f6200000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000005','gym_admin','revoked'),
  ('f6200000-0000-4000-8000-000000000003','f6100000-0000-4000-8000-000000000006','gym_admin','active'),
  ('f6200000-0000-4000-8000-000000000004','f6100000-0000-4000-8000-000000000007','gym_admin','active'),
  ('f6200000-0000-4000-8000-000000000005','f6100000-0000-4000-8000-000000000002','gym_admin','active');

insert into public.gym_settings (gym_id,timezone,currency,opening_hours) values
  ('f6200000-0000-4000-8000-000000000001','UTC','PKR','[null,null,null,null,null,null,null]'),
  ('f6200000-0000-4000-8000-000000000002','UTC','JPY','[null,null,null,null,null,null,null]'),
  ('f6200000-0000-4000-8000-000000000003','UTC','PKR','[null,null,null,null,null,null,null]'),
  ('f6200000-0000-4000-8000-000000000005','UTC','KWD','[null,null,null,null,null,null,null]');

insert into public.membership_plans (id, gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status) values
  ('f6300000-0000-4000-8000-000000000001', 'f6200000-0000-4000-8000-000000000002', 'Gym B existing plan', 1, 3500, 'JPY', 0, 'active');

select ok((select relrowsecurity from pg_class where oid = 'public.membership_plans'::regclass), 'plan RLS is enabled');
select is((select array_agg(column_name::text order by column_name collate pg_catalog."C")
  from information_schema.columns where table_schema='public' and table_name='membership_plans'
    and has_column_privilege('authenticated','public.membership_plans',column_name,'SELECT')),
  array['currency','currency_minor_digits','description','duration_months','gym_id','id','name','price_minor','status','updated_at']::text[],
  'exact plan read projection');
select is((select array_agg(column_name::text order by column_name collate pg_catalog."C")
  from information_schema.columns where table_schema='public' and table_name='membership_plans'
    and has_column_privilege('authenticated','public.membership_plans',column_name,'INSERT')),
  array['currency','currency_minor_digits','description','duration_months','gym_id','name','price_minor','status']::text[],
  'only plan creation fields are insertable');
select is((select array_agg(column_name::text order by column_name collate pg_catalog."C")
  from information_schema.columns where table_schema='public' and table_name='membership_plans'
    and has_column_privilege('authenticated','public.membership_plans',column_name,'UPDATE')),
  array['status']::text[], 'only plan status is editable');
select ok(not has_table_privilege('authenticated','public.membership_plans','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  and not has_any_column_privilege('authenticated','public.membership_plans','SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, UPDATE WITH GRANT OPTION')
  and not has_any_column_privilege('anon','public.membership_plans','SELECT,INSERT,UPDATE')
  and not has_any_column_privilege('service_role','public.membership_plans','SELECT,INSERT,UPDATE'),
  'no broad grants, grant options, or guest and service access');

set local role authenticated;
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000001'::uuid, 'claim 1 resolves the expected user');
select is((select count(id) from public.membership_plans),0::bigint,'Gym A cannot see Gym B plans');
select lives_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Strength 12', 12, 999999, 'PKR', 2, 'active')$$, 'Gym A admin creates an active yearly plan');
select lives_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Intro Pass', 2, 1, 'PKR', 2, 'inactive')$$, 'Gym A admin can create an inactive custom plan at the minimum price');
select results_eq($$select name,duration_months,price_minor,currency,currency_minor_digits,status from public.membership_plans order by name$$,
  $$values ('Intro Pass'::text,2::smallint,1::bigint,'PKR'::text,2::smallint,'inactive'::text),
    ('Strength 12',12::smallint,999999::bigint,'PKR',2::smallint,'active')$$,
  'exact integer prices and the approved fields are readable');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'sTrEnGtH 12', 12, 999999, 'PKR', 2, 'active')$$, '23505', null, 'plan names are unique within a gym regardless of case');
select lives_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Intro Pass', 12, 999999, 'PKR', 2, 'active')$$, 'an active replacement can reuse an inactive name');
select throws_ok($$update public.membership_plans set status='active' where name='Intro Pass' and status='inactive'$$,
  '23505', null, 'reactivation fails when a replacement is active');
select results_eq($$select status,duration_months,price_minor from public.membership_plans where name='Intro Pass' order by duration_months$$,
  $$values ('inactive'::text,2::smallint,1::bigint),('active'::text,12::smallint,999999::bigint)$$,
  'a failed reactivation keeps both the original and replacement intact');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Wrong currency', 1, 12000, 'USD', 2, 'active')$$, '42501', null, 'database setup requires the current gym currency');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Wrong scale', 1, 12000, 'PKR', 3, 'active')$$, '23514', null, 'database rejects incorrect currency precision');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Negative price', 1, -1, 'PKR', 2, 'active')$$, '23514', null, 'negative prices are invalid');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Free plan', 1, 0, 'PKR', 2, 'inactive')$$, '23514', null, 'zero prices are invalid even on an inactive plan');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Oversized price', 1, 1000000000000, 'PKR', 2, 'active')$$, '23514', null, 'price cannot exceed the cap');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Fractional minor units', 1, '1.5', 'PKR', 2, 'active')$$, '22P02', null, 'minor units must be whole integers');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Zero duration', 0, 999999, 'PKR', 2, 'active')$$, '23514', null, 'zero duration is invalid');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Excess duration', 61, 999999, 'PKR', 2, 'active')$$, '23514', null, 'duration cannot exceed sixty months');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Blank duration', null, 999999, 'PKR', 2, 'active')$$, '23502', null, 'duration is required');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', ' Bad name ', 12, 999999, 'PKR', 2, 'active')$$, '23514', null, 'the database prohibits untrimmed names');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Bad status', 1, 1, 'PKR', 2, 'archived')$$, '23514', null, 'the database prohibits invalid status');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000002', 'Cross-gym plan', 1, 1000, 'JPY', 0, 'active')$$, '42501', null, 'Gym A cannot insert a plan in Gym B');
select results_eq($$with changed as (update public.membership_plans set status='inactive' where id='f6300000-0000-4000-8000-000000000001' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'Gym A cannot change a Gym B plan');
select throws_ok($$update public.membership_plans set id=gen_random_uuid() where name='Strength 12'$$, '42501', null, 'protected column id cannot be edited');
select throws_ok($$update public.membership_plans set gym_id='f6200000-0000-4000-8000-000000000002' where name='Strength 12'$$, '42501', null, 'protected column gym_id cannot be edited');
select throws_ok($$update public.membership_plans set price_minor=2 where name='Strength 12'$$, '42501', null, 'protected column price_minor cannot be edited');
select throws_ok($$update public.membership_plans set name='Replacement' where name='Strength 12'$$, '42501', null, 'protected column name cannot be edited');
select throws_ok($$update public.membership_plans set description='Edited' where name='Strength 12'$$, '42501', null, 'protected column description cannot be edited');
select throws_ok($$update public.membership_plans set duration_months=1 where name='Strength 12'$$, '42501', null, 'protected column duration_months cannot be edited');
select throws_ok($$update public.membership_plans set currency='USD' where name='Strength 12'$$, '42501', null, 'protected column currency cannot be edited');
select throws_ok($$update public.membership_plans set currency_minor_digits=0 where name='Strength 12'$$, '42501', null, 'protected column currency_minor_digits cannot be edited');
select throws_ok($$update public.membership_plans set created_at=now() where name='Strength 12'$$, '42501', null, 'protected column created_at cannot be edited');
select throws_ok($$update public.membership_plans set updated_at=now() where name='Strength 12'$$, '42501', null, 'protected column updated_at cannot be edited');
select throws_ok($$delete from public.membership_plans where name='Strength 12'$$, '42501', null, 'ordinary admins cannot delete plans');
select throws_ok($$select created_at from public.membership_plans$$, '42501', null, 'created_at is outside the ordinary projection');
select throws_ok($$insert into public.membership_plans (id, gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status) values (gen_random_uuid(),'f6200000-0000-4000-8000-000000000001','Caller identity',1,1,'PKR',2,'active')$$, '42501', null, 'ordinary admins cannot supply a plan ID');

create temporary table original_strength_plan on commit drop as
  select id,gym_id,name,price_minor,currency,currency_minor_digits,duration_months,updated_at
  from public.membership_plans where name='Strength 12';
select lives_ok($$update public.membership_plans set status='inactive' where name='Strength 12' and status='active'$$, 'Gym A admin can deactivate a plan');
select is((select status from public.membership_plans where name='Strength 12'),'inactive'::text,'deactivation succeeds');
select ok((select p.updated_at > original.updated_at
  from public.membership_plans p join pg_temp.original_strength_plan original using(id)), 'an accepted status change advances its timestamp');
select results_eq($$with changed as (update public.membership_plans set status='inactive' where name='Strength 12' and status='active' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'a stale status predicate updates no rows');
select lives_ok($$update public.membership_plans set status='active' where name='Strength 12' and status='inactive'$$, 'Gym A admin can reactivate a plan');
select is((select status from public.membership_plans where name='Strength 12'),'active'::text,'reactivation succeeds');
select results_eq($$select id,gym_id,name,price_minor,currency,currency_minor_digits,duration_months from public.membership_plans where name='Strength 12'$$,
  $$select id,gym_id,name,price_minor,currency,currency_minor_digits,duration_months from pg_temp.original_strength_plan$$,
  'both status changes preserve plan identity and financial terms');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000002'::uuid, 'claim 2 resolves the expected user');
select lives_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000002', 'Strength 12', 1, 3750, 'JPY', 0, 'active')$$, 'a different gym can reuse the plan name and store JPY whole units');
select lives_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000005', 'KWD plan', 3, 1325, 'KWD', 3, 'active')$$, 'a three-decimal currency stores exact minor units');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000005', 'Incorrect KWD scale', 3, 1325, 'KWD', 2, 'active')$$, '23514', null, 'three-decimal currency enforces its recorded scale');
select is((select count(id) from public.membership_plans where gym_id='f6200000-0000-4000-8000-000000000001'),0::bigint,'Gym B sees no Gym A plans');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000003'::uuid, 'claim 3 resolves the expected user');
select is((select count(id) from public.membership_plans),0::bigint,'trainer cannot read plans');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Unauthorized new plan', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'trainer cannot create plans');
select results_eq($$with changed as (update public.membership_plans set status='inactive' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'trainer cannot change statuses');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000004';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000004'::uuid, 'claim 4 resolves the expected user');
select is((select count(id) from public.membership_plans),0::bigint,'member cannot read plans');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Unauthorized new plan', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'member cannot create plans');
select results_eq($$with changed as (update public.membership_plans set status='inactive' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'member cannot change statuses');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000005';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000005'::uuid, 'claim 5 resolves the expected user');
select is((select count(id) from public.membership_plans),0::bigint,'revoked admin cannot read plans');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Unauthorized new plan', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'revoked admin cannot create plans');
select results_eq($$with changed as (update public.membership_plans set status='inactive' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'revoked admin cannot change statuses');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000006';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000006","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000006'::uuid, 'claim 6 resolves the expected user');
select is((select count(id) from public.membership_plans),0::bigint,'suspended gym admin cannot read plans');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000003', 'Unauthorized new plan', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'suspended gym admin cannot create plans');
select results_eq($$with changed as (update public.membership_plans set status='inactive' returning 1) select count(*) from changed$$,
  $$values (0::bigint)$$, 'suspended gym admin cannot change statuses');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000007';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000007","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000007'::uuid, 'claim 7 resolves the expected user');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000004', 'No gym currency', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'an unconfigured gym cannot create plans');

set local request.jwt.claim.sub='';
set local "request.jwt.claims"='{"role":"authenticated"}';
select ok(auth.uid() is null,'a missing JWT subject is null');
select is((select count(id) from public.membership_plans),0::bigint,'a missing JWT subject cannot read plans');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Strength 12', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'a missing JWT subject cannot create a plan');
set local role anon;
select throws_ok($$select id from public.membership_plans$$, '42501', null, 'anonymous access is denied');
select throws_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000001', 'Strength 12', 12, 999999, 'PKR', 2, 'active')$$, '42501', null, 'anonymous writes are denied');
reset role;

set local role authenticated;
set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000001'::uuid, 'claim 1 resolves the expected user');
select throws_ok($$select public.save_gym_settings(
  'f6200000-0000-4000-8000-000000000001', 'Should not rename', 'Europe/London', 'USD', '[null,null,null,null,null,null,null]',
  (select updated_at from public.gym_settings where gym_id='f6200000-0000-4000-8000-000000000001'))$$,
  '23503', null, 'settings RPC cannot change currency when an active plan references it');
select results_eq($$select g.name,s.timezone,s.currency from public.gyms g join public.gym_settings s on s.gym_id=g.id$$,
  $$values ('Plan Gym 1'::text,'UTC'::text,'PKR'::text)$$, 'a blocked currency change leaves gym metadata and settings unchanged');
select lives_ok($$update public.membership_plans set status='inactive'$$, 'Gym A can deactivate its entire catalogue');
select throws_ok($$select public.save_gym_settings(
  'f6200000-0000-4000-8000-000000000001', 'Should not rename', 'UTC', 'USD', '[null,null,null,null,null,null,null]',
  (select updated_at from public.gym_settings where gym_id='f6200000-0000-4000-8000-000000000001'))$$,
  '23503', null, 'all-inactive plans still lock the existing currency');
select is(public.save_gym_settings(
  'f6200000-0000-4000-8000-000000000001', 'Renamed safely', 'Europe/London', 'PKR', '[null,null,null,null,null,null,null]',
  (select updated_at from public.gym_settings where gym_id='f6200000-0000-4000-8000-000000000001')),
  true, 'other settings can be changed while retaining the locked currency');
select results_eq($$select price_minor,currency,currency_minor_digits from public.membership_plans where name='Strength 12'$$,
  $$values (999999::bigint,'PKR'::text,2::smallint)$$, 'the historical plan keeps the original price and denomination');

set local request.jwt.claim.sub = 'f6100000-0000-4000-8000-000000000007';
set local "request.jwt.claims" = '{"sub":"f6100000-0000-4000-8000-000000000007","role":"authenticated"}';
select is(auth.uid(), 'f6100000-0000-4000-8000-000000000007'::uuid, 'claim 7 resolves the expected user');
select is(public.save_gym_settings(
  'f6200000-0000-4000-8000-000000000004', 'Plan Gym 4', 'UTC', 'PKR', '[null,null,null,null,null,null,null]', null),
  true, 'gym settings can be initialized without plans');
select is(public.save_gym_settings(
  'f6200000-0000-4000-8000-000000000004', 'Plan Gym 4', 'UTC', 'USD', '[null,null,null,null,null,null,null]',
  (select updated_at from public.gym_settings where gym_id='f6200000-0000-4000-8000-000000000004')),
  true, 'currency can change before the first plan');
select lives_ok($$insert into public.membership_plans (gym_id, name, duration_months, price_minor, currency, currency_minor_digits, status)
  values ('f6200000-0000-4000-8000-000000000004', 'New denomination', 60, 3500, 'USD', 2, 'active')$$, 'first plan uses the updated currency and accepts sixty months');
reset role;

select * from finish();
rollback;
