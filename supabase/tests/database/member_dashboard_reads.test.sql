begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;
select plan(40);

insert into auth.users (id, email)
select format('6a010000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid, 'dashboard-' || n || '@example.test'
from generate_series(1, 8) as n;
insert into public.profiles (id, full_name, phone)
select id, 'Profile ' || split_part(email, '@', 1), '+10000000000' from auth.users where email like 'dashboard-%@example.test';
insert into public.gyms (id, name, slug, status) values
  ('6a020000-0000-4000-8000-000000000001','Dashboard A','dashboard-a','active'),
  ('6a020000-0000-4000-8000-000000000002','Dashboard B','dashboard-b','active'),
  ('6a020000-0000-4000-8000-000000000003','Dashboard C','dashboard-c','suspended');
insert into public.gym_members (gym_id,user_id,role,status)
select format('6a020000-0000-4000-8000-%s', lpad(gym::text, 12, '0'))::uuid,
  format('6a010000-0000-4000-8000-%s', lpad(actor::text, 12, '0'))::uuid, role, status
from (values (1,1,'member','active'), (2,1,'member','active'), (1,2,'member','active'),
  (3,1,'member','active'), (1,3,'gym_admin','active'), (1,4,'trainer','active'),
  (1,5,'member','revoked'), (1,6,'member','active'), (1,7,'member','active'), (1,8,'member','active'),
  (2,6,'gym_admin','active')) as fixture(gym,actor,role,status);
insert into public.members (id,gym_id,user_id,full_name,member_number,status)
select format('6a030000-0000-4000-8000-%s', lpad(member::text, 12, '0'))::uuid,
  format('6a020000-0000-4000-8000-%s', lpad(gym::text, 12, '0'))::uuid,
  format('6a010000-0000-4000-8000-%s', lpad(actor::text, 12, '0'))::uuid,
  'Customer ' || member, 'DASH-' || member, status
from (values (1,1,1,'active'), (2,2,1,'active'), (3,1,2,'active'), (4,3,1,'active'),
  (5,1,5,'active'), (6,1,6,'active'), (7,1,8,'archived')) as fixture(member,gym,actor,status);
insert into public.gym_settings (gym_id,timezone,currency,opening_hours)
select id,case when slug='dashboard-a' then 'America/New_York' else 'Asia/Karachi' end,'PKR','[null,null,null,null,null,null,null]'::jsonb
from public.gyms where slug like 'dashboard-%';
insert into public.membership_plans (id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits,status)
select id,id,'Catalogue name',1,200000,'PKR',2,'active' from public.gyms where slug like 'dashboard-%';
insert into public.membership_assignments (id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select id,gym_id,id,gym_id,'2026-11-29','Historical plan ' || member_number,1,200000,'PKR',2 from public.members where member_number like 'DASH-%';
insert into public.membership_assignments (gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select gym_id,member_id,plan_id,id,ends_before,'Renewal snapshot',1,200000,'PKR',2
from public.membership_assignments where id='6a030000-0000-4000-8000-000000000001';

select throws_ok($$insert into public.members (gym_id,user_id,full_name,member_number) values
  ('6a020000-0000-4000-8000-000000000001','6a010000-0000-4000-8000-000000000001','Duplicate','DASH-DUP')$$,
  '23505',null,'one active link per identity per gym');
select ok((select not prosecdef and proconfig=array['search_path=""'] from pg_proc
  where oid='public.member_dashboard_context(uuid)'::regprocedure),'public wrapper uses invoker and pinned path');
select ok((select prosecdef and proconfig=array['search_path=""'] and pg_get_userbyid(proowner)='studio_member_dashboard_reader'
  from pg_proc where oid='studio_private.member_dashboard_context(uuid)'::regprocedure),'private definer uses restricted owner and pinned path');
select ok((select not rolcanlogin and not rolinherit and not rolsuper and not rolcreaterole and not rolbypassrls
  from pg_roles where rolname='studio_member_dashboard_reader') and not pg_has_role('authenticated','studio_member_dashboard_reader','MEMBER'),
  'reader cannot log in, bypass RLS or be assumed by authenticated');
select ok(not has_schema_privilege('studio_member_dashboard_reader','public','CREATE')
  and not has_schema_privilege('studio_member_dashboard_reader','studio_private','CREATE')
  and not has_any_column_privilege('studio_member_dashboard_reader','public.membership_assignments','SELECT,INSERT,UPDATE')
  and not has_any_column_privilege('studio_member_dashboard_reader','public.members','INSERT,UPDATE'), 'reader has no schema creation or membership write privilege');
select ok(not has_column_privilege('studio_member_dashboard_reader','public.profiles','phone','SELECT')
  and not has_column_privilege('studio_member_dashboard_reader','public.gym_settings','opening_hours','SELECT')
  and not has_column_privilege('studio_member_dashboard_reader','public.members','member_number','SELECT'), 'reader sees only fields required by context');
select ok(not has_function_privilege('anon','public.member_dashboard_context(uuid)','EXECUTE')
  and not has_function_privilege('service_role','public.member_dashboard_context(uuid)','EXECUTE')
  and not has_function_privilege('anon','studio_private.member_dashboard_context(uuid)','EXECUTE'), 'anonymous and service roles lack context execution');

set local role authenticated;
set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is(auth.uid(),'6a010000-0000-4000-8000-000000000001'::uuid,'member JWT resolves to its own identity');
select results_eq($$select full_name,member_id,timezone from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')$$,
  $$values ('Profile dashboard-1'::text,'6a030000-0000-4000-8000-000000000001'::uuid,'America/New_York'::text)$$,'context resolves profile and A link');
select is((select member_id from public.member_dashboard_context('6a020000-0000-4000-8000-000000000002')),
  '6a030000-0000-4000-8000-000000000002'::uuid,'same identity separately resolves B link');
select results_eq($$select starts_on,ends_before,plan_name from public.membership_assignments
  where gym_id='6a020000-0000-4000-8000-000000000001' order by starts_on$$,
  $$values ('2026-11-29'::date,'2026-12-29'::date,'Historical plan DASH-1'::text),
    ('2026-12-29'::date,'2027-01-29'::date,'Renewal snapshot'::text)$$,'member reads only A terms and their unchanged snapshots');
select is((select count(id) from public.membership_assignments where gym_id='6a020000-0000-4000-8000-000000000002'),1::bigint,'own B timeline is separate');
select is((select count(id) from public.membership_assignments where member_id='6a030000-0000-4000-8000-000000000003'),0::bigint,'forged same-gym member filter returns no rows');
select is((select count(*) from public.member_dashboard_context('6a020000-0000-4000-8000-000000000003')),0::bigint,'suspended gym context is denied');
select is((select count(id) from public.membership_assignments where gym_id='6a020000-0000-4000-8000-000000000003'),0::bigint,'suspended timeline is denied');
select throws_ok($$select user_id from public.members$$,'42501',null,'API role cannot select identity links');
select throws_ok($$select full_name from public.profiles$$,'42501',null,'API role cannot directly select profiles');
select is((select count(timezone) from public.gym_settings),0::bigint,'member cannot directly read gym settings');
select throws_ok($$insert into public.membership_assignments (gym_id) values (null)$$,'42501',null,'member cannot directly insert');
select throws_ok($$update public.membership_assignments set plan_name='replaced'$$,'42501',null,'member cannot update snapshots');
select throws_ok($$delete from public.membership_assignments$$,'42501',null,'member cannot delete history');
select throws_ok($$select public.append_membership_assignment('6a020000-0000-4000-8000-000000000001',null,null,null,null)$$,'42501',null,'member cannot call admin assignment');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000002';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select is((select count(id) from public.membership_assignments),1::bigint,'other member sees only their record across all gyms');
select is((select count(*) from public.member_dashboard_context('6a020000-0000-4000-8000-000000000002')),0::bigint,'context denies foreign gym');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000003';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false}';
select is((select count(id) from public.membership_assignments),6::bigint,'admin still sees all own-gym terms');
select is((select count(*) from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')),0::bigint,'admin cannot access Member context');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000004';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000004","role":"authenticated","is_anonymous":false}';
select is((select count(id) from public.membership_assignments),0::bigint,'trainer cannot read memberships');
select is((select count(*) from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')),0::bigint,'trainer cannot access Member context');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000005';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000005","role":"authenticated","is_anonymous":false}';
select is((select count(id) from public.membership_assignments),0::bigint,'revoked link cannot read terms');
select is((select count(*) from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')),0::bigint,'revoked member cannot resolve context');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000006';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000006","role":"authenticated","is_anonymous":true}';
select is(auth.uid(),'6a010000-0000-4000-8000-000000000006'::uuid,'anonymous Auth JWT has a real subject');
select is((select count(id) from public.membership_assignments),0::bigint,'anonymous Auth denied despite active member and admin roles');
select is((select count(*) from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')),0::bigint,'anonymous Auth cannot resolve context');
select throws_ok($$select public.append_membership_assignment('6a020000-0000-4000-8000-000000000002',null,null,null,null)$$,'42501',null,
  'anonymous Auth with a privileged membership cannot write');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000007';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000007","role":"authenticated","is_anonymous":false}';
select results_eq($$select full_name,member_id from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')$$,
  $$values ('Profile dashboard-7'::text,null::uuid)$$,'unlinked account gets its own profile without a member ID');

set local request.jwt.claim.sub='6a010000-0000-4000-8000-000000000008';
set local "request.jwt.claims"='{"sub":"6a010000-0000-4000-8000-000000000008","role":"authenticated","is_anonymous":false}';
select is((select member_id from public.member_dashboard_context('6a020000-0000-4000-8000-000000000001')),null::uuid,'archived link does not resolve as active');
select is((select count(id) from public.membership_assignments),0::bigint,'archived link cannot read history');

set local role anon;
set local request.jwt.claim.sub='';
set local "request.jwt.claims"='{"role":"anon"}';
select throws_ok($$select public.member_dashboard_context(null)$$,'42501',null,'unauthenticated API role cannot call context');
select throws_ok($$select id from public.membership_assignments$$,'42501',null,'unauthenticated API role cannot read history');
reset role;
select is((select count(*) from public.membership_assignments),8::bigint,'denied writes preserve every original term');
select * from finish();
rollback;
