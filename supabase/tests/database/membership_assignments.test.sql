begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;
select plan(40);

insert into auth.users (id,email) values
  ('5c010000-0000-4000-8000-000000000001','assignment-admin@example.test'),
  ('5c010000-0000-4000-8000-000000000002','assignment-trainer@example.test'),
  ('5c010000-0000-4000-8000-000000000003','assignment-member@example.test'),
  ('5c010000-0000-4000-8000-000000000004','assignment-revoked@example.test'),
  ('5c010000-0000-4000-8000-000000000005','assignment-suspended@example.test');
insert into public.gyms (id,name,slug,status) values
  ('5c020000-0000-4000-8000-000000000001','Timeline A','timeline-a','active'),
  ('5c020000-0000-4000-8000-000000000002','Timeline B','timeline-b','active'),
  ('5c020000-0000-4000-8000-000000000003','Timeline C','timeline-c','suspended');
insert into public.gym_members (gym_id,user_id,role,status) values
  ('5c020000-0000-4000-8000-000000000001','5c010000-0000-4000-8000-000000000001','gym_admin','active'),
  ('5c020000-0000-4000-8000-000000000001','5c010000-0000-4000-8000-000000000002','trainer','active'),
  ('5c020000-0000-4000-8000-000000000001','5c010000-0000-4000-8000-000000000003','member','active'),
  ('5c020000-0000-4000-8000-000000000001','5c010000-0000-4000-8000-000000000004','gym_admin','revoked'),
  ('5c020000-0000-4000-8000-000000000003','5c010000-0000-4000-8000-000000000005','gym_admin','active');
insert into public.members (id,gym_id,user_id,full_name,member_number,status) values
  ('5c030000-0000-4000-8000-000000000001','5c020000-0000-4000-8000-000000000001','5c010000-0000-4000-8000-000000000003','Timeline Member','TIM-1','active'),
  ('5c030000-0000-4000-8000-000000000002','5c020000-0000-4000-8000-000000000001',null,'Archived Member','TIM-2','archived'),
  ('5c030000-0000-4000-8000-000000000003','5c020000-0000-4000-8000-000000000002',null,'Foreign Member','TIM-3','active'),
  ('5c030000-0000-4000-8000-000000000004','5c020000-0000-4000-8000-000000000003',null,'Suspended Member','TIM-4','active');
insert into public.gym_settings (gym_id,timezone,currency,opening_hours)
  select id,'Asia/Karachi','PKR','[null,null,null,null,null,null,null]'::jsonb from public.gyms where slug like 'timeline-%';
insert into public.membership_plans
  (id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits,status) values
  ('5c040000-0000-4000-8000-000000000001','5c020000-0000-4000-8000-000000000001','Original Monthly',1,200000,'PKR',2,'active'),
  ('5c040000-0000-4000-8000-000000000002','5c020000-0000-4000-8000-000000000002','Foreign Monthly',1,150000,'PKR',2,'active'),
  ('5c040000-0000-4000-8000-000000000003','5c020000-0000-4000-8000-000000000001','Inactive Monthly',1,100000,'PKR',2,'inactive');
insert into public.membership_assignments
  (id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits) values
  ('5c050000-0000-4000-8000-000000000001','5c020000-0000-4000-8000-000000000002','5c030000-0000-4000-8000-000000000003',
   '5c040000-0000-4000-8000-000000000002','2024-02-29','Foreign Monthly',1,150000,'PKR',2);

select ok((select relrowsecurity from pg_class where oid='public.membership_assignments'::regclass),'timeline RLS enabled');
select ok(not has_any_column_privilege('authenticated','public.membership_assignments','INSERT,UPDATE')
  and not has_table_privilege('authenticated','public.membership_assignments','SELECT,DELETE,TRUNCATE,TRIGGER,REFERENCES,MAINTAIN'),
  'authenticated users have narrow read access and no table writes');
select ok(not has_any_column_privilege('anon','public.membership_assignments','SELECT,INSERT,UPDATE')
  and not has_any_column_privilege('service_role','public.membership_assignments','SELECT,INSERT,UPDATE'),
  'anonymous and service roles have no timeline columns');
select ok(not has_function_privilege('anon','public.append_membership_assignment(uuid,uuid,uuid,date,uuid)','EXECUTE')
  and not has_function_privilege('service_role','public.append_membership_assignment(uuid,uuid,uuid,date,uuid)','EXECUTE'),
  'append entry point is reserved for authenticated callers');
select ok((select prosecdef and proconfig=array['search_path=""'] and pg_get_userbyid(proowner)='studio_membership_assignment_writer'
  from pg_proc where oid='studio_private.append_membership_assignment(uuid,uuid,uuid,date,uuid)'::regprocedure),
  'private append uses a restricted owner and fixed search path');
select ok((select not rolcanlogin and not rolsuper and not rolbypassrls
  from pg_roles where rolname='studio_membership_assignment_writer')
  and not has_any_column_privilege('studio_membership_assignment_writer','public.members','INSERT,UPDATE')
  and not has_any_column_privilege('studio_membership_assignment_writer','public.membership_plans','INSERT,UPDATE')
  and not has_any_column_privilege('studio_membership_assignment_writer','public.gym_settings','INSERT,UPDATE')
  and not has_any_column_privilege('studio_membership_assignment_writer','public.membership_assignments','UPDATE'),
  'writer cannot log in, bypass RLS, alter source data, or rewrite history');

set local role authenticated;
set local request.jwt.claim.sub='5c010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"5c010000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(auth.uid(),'5c010000-0000-4000-8000-000000000001'::uuid,'admin JWT resolves to its user');
select is((select count(id) from public.membership_assignments),0::bigint,'no cross-gym reads');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000002','5c030000-0000-4000-8000-000000000003','5c040000-0000-4000-8000-000000000002','2024-01-31',null)$$,
  '42501',null,'cannot append for a foreign gym');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000003','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,
  'PT422',null,'cannot attach a foreign member to own gym');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000002','2024-01-31',null)$$,
  'PT422',null,'cannot attach a foreign plan to own member');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000002','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,
  'PT422',null,'archived members cannot receive assignments');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000003','2024-01-31',null)$$,
  'PT422',null,'inactive plans cannot be assigned');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','infinity',null)$$,
  '22023',null,'an infinite calendar date is invalid');
select throws_ok($$insert into public.membership_assignments (plan_name) values ('forged')$$,'42501',null,'cannot bypass RPC with a direct insert');
select lives_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,
  'eligible Gym Admin assigns an active plan');
select results_eq($$select plan_name,starts_on,ends_before,price_minor,currency,currency_minor_digits,duration_months from public.membership_assignments$$,
  $$values ('Original Monthly'::text,date '2024-01-31',date '2024-02-29',200000::bigint,'PKR'::text,2::smallint,1::smallint)$$,
  'immutable snapshots match the plan and January 31 clamps to February 29');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-06-01',null)$$,
  'PT409',null,'a replay of the initial form is rejected even at a non-overlapping date');
select throws_ok($$select public.append_membership_assignment(
   '5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-02-28',
   (select id from public.membership_assignments where starts_on='2024-01-31'))$$,'23P01',null,'renewals cannot overlap');
select lives_ok($$select public.append_membership_assignment(
   '5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-02-29',
   (select id from public.membership_assignments where starts_on='2024-01-31'))$$,'the first term expiry is a valid consecutive renewal start');
select results_eq($$select starts_on,ends_before,previous_id is not null from public.membership_assignments order by starts_on$$,
  $$values(date '2024-01-31',date '2024-02-29',false),(date '2024-02-29',date '2024-03-29',true)$$,
  'old period retained and renewal end uses its own start day');
select throws_ok($$update public.membership_assignments set plan_name='changed',price_minor=1$$,'42501',null,'ordinary admins cannot change historical terms');
select throws_ok($$delete from public.membership_assignments$$,'42501',null,'ordinary admins cannot delete history');
select lives_ok($$update public.membership_plans set status='inactive' where id='5c040000-0000-4000-8000-000000000001'$$,'deactivation is still permitted');
select is((select count(id) from public.membership_assignments where price_minor=200000 and plan_name='Original Monthly'),2::bigint,'deactivation preserves both snapshots');
select throws_ok($$select public.append_membership_assignment(
   '5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-03-29',
   (select id from public.membership_assignments where starts_on='2024-02-29'))$$,'PT422',null,'an inactive historical plan cannot be renewed');

set local request.jwt.claim.sub='5c010000-0000-4000-8000-000000000002';
set local "request.jwt.claims"='{"sub":"5c010000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(id) from public.membership_assignments),0::bigint,'trainer cannot see histories');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,'42501',null,'trainer cannot append');
set local request.jwt.claim.sub='5c010000-0000-4000-8000-000000000003';
set local "request.jwt.claims"='{"sub":"5c010000-0000-4000-8000-000000000003","role":"authenticated"}';
select is((select count(id) from public.membership_assignments),0::bigint,'customer cannot see even own history in this phase');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,'42501',null,'customer cannot append');
set local request.jwt.claim.sub='5c010000-0000-4000-8000-000000000004';
set local "request.jwt.claims"='{"sub":"5c010000-0000-4000-8000-000000000004","role":"authenticated"}';
select is((select count(id) from public.membership_assignments),0::bigint,'revoked admin cannot see history');
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,'42501',null,'revoked admin cannot append');
set local request.jwt.claim.sub='5c010000-0000-4000-8000-000000000005';
set local "request.jwt.claims"='{"sub":"5c010000-0000-4000-8000-000000000005","role":"authenticated"}';
select throws_ok($$select public.append_membership_assignment('5c020000-0000-4000-8000-000000000003','5c030000-0000-4000-8000-000000000004','5c040000-0000-4000-8000-000000000001','2024-01-31',null)$$,'42501',null,'suspended gym admin cannot append');
set local role anon;
select throws_ok($$select id from public.membership_assignments$$,'42501',null,'anonymous reads are denied');
select throws_ok($$select public.append_membership_assignment(null,null,null,null,null)$$,'42501',null,'anonymous appends are denied');
reset role;

select throws_ok($$insert into public.membership_assignments
 (gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
 select gym_id,member_id,plan_id,id,'2024-02-10','Overlap',1,1,'PKR',2 from public.membership_assignments
 where member_id='5c030000-0000-4000-8000-000000000001' and starts_on='2024-02-29'$$,'23P01',null,
 'exclusion constraint blocks overlap even outside the RPC');
select throws_ok($$insert into public.membership_assignments
 (gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
 values ('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000001','5c040000-0000-4000-8000-000000000001',
  '5c050000-0000-4000-8000-000000000001','2090-01-01','Forged predecessor',1,1,'PKR',2)$$,'23503',null,'predecessor must belong to the same gym and member');
select throws_ok($$insert into public.membership_assignments
 (gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
 values ('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000002','5c040000-0000-4000-8000-000000000002',
  '2091-01-01','Forged plan',1,1,'PKR',2)$$,'23503',null,'composite plan key forbids cross-gym references');
select throws_ok($$insert into public.membership_assignments
 (gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
 values ('5c020000-0000-4000-8000-000000000001','5c030000-0000-4000-8000-000000000003','5c040000-0000-4000-8000-000000000001',
  '2091-01-01','Forged member',1,1,'PKR',2)$$,'23503',null,'composite member key forbids cross-gym references');
select is((date '2024-02-29' + make_interval(months => 12))::date,date '2025-02-28','yearly leap-day term clamps numerically');

select * from finish();
rollback;
