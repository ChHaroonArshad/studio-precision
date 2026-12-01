begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;
select plan(51);

insert into auth.users (id, email)
select format('6b010000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid, 'attendance-' || n || '@example.test'
from generate_series(1, 8) as n;
insert into public.gyms (id,name,slug,status) values
  ('6b020000-0000-4000-8000-000000000001','Attendance A','attendance-a','active'),
  ('6b020000-0000-4000-8000-000000000002','Attendance B','attendance-b','active'),
  ('6b020000-0000-4000-8000-000000000003','Attendance C','attendance-c','suspended'),
  ('6b020000-0000-4000-8000-000000000004','Attendance D','attendance-d','active');
insert into public.gym_members (gym_id,user_id,role,status)
select format('6b020000-0000-4000-8000-%s', lpad(gym::text, 12, '0'))::uuid,
  format('6b010000-0000-4000-8000-%s', lpad(actor::text, 12, '0'))::uuid, role, status
from (values (1,1,'gym_admin','active'),(4,1,'gym_admin','active'),(1,2,'member','active'),(2,2,'member','active'),
  (1,3,'member','active'),(1,4,'trainer','active'),(1,5,'gym_admin','revoked'),(3,6,'gym_admin','active'),
  (1,7,'member','revoked'),(1,8,'member','active')) as fixture(gym,actor,role,status);
insert into public.members (id,gym_id,user_id,full_name,member_number,status)
select format('6b030000-0000-4000-8000-%s', lpad(member::text, 12, '0'))::uuid,
  format('6b020000-0000-4000-8000-%s', lpad(gym::text, 12, '0'))::uuid,
  case when actor is not null then format('6b010000-0000-4000-8000-%s', lpad(actor::text, 12, '0'))::uuid end,
  'Customer ' || member, 'ATT-' || member, status
from (values (1,1,2,'active'),(2,1,3,'active'),(3,2,2,'active'),(4,3,null,'active'),
  (5,1,7,'active'),(7,1,8,'archived'),(8,4,null,'active')) as fixture(member,gym,actor,status);
insert into public.gym_settings (gym_id,timezone,currency,opening_hours)
select id,case when slug='attendance-b' then 'America/New_York' else 'Asia/Karachi' end,'PKR','[null,null,null,null,null,null,null]'::jsonb
from public.gyms where slug in ('attendance-a','attendance-b','attendance-c');
insert into public.attendance (gym_id,member_id,timezone,checked_in_at) values
  ('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001','Asia/Karachi','2024-02-29 18:59:59+00'),
  ('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001','Asia/Karachi','2024-02-29 19:00:00+00'),
  ('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000002','Asia/Karachi','2024-02-29 19:00:00+00'),
  ('6b020000-0000-4000-8000-000000000002','6b030000-0000-4000-8000-000000000003','America/New_York','2024-03-10 04:59:59+00'),
  ('6b020000-0000-4000-8000-000000000003','6b030000-0000-4000-8000-000000000004','Asia/Karachi','2024-02-29 19:00:00+00'),
  ('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000005','Asia/Karachi','2024-02-29 19:00:00+00'),
  ('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000007','Asia/Karachi','2024-02-29 19:00:00+00');

select ok((select relrowsecurity from pg_class where oid='public.attendance'::regclass),'attendance RLS is enabled');
select ok((select not prosecdef and proconfig=array['search_path=""'] from pg_proc where oid='public.record_attendance(uuid,uuid,date)'::regprocedure),'API wrapper is invoker with a pinned path');
select ok((select prosecdef and proconfig=array['search_path=""'] and pg_get_userbyid(proowner)='studio_attendance_writer' from pg_proc where oid='studio_private.record_attendance(uuid,uuid,date)'::regprocedure),'private function has a restricted owner and pinned path');
select ok((select not rolcanlogin and not rolinherit and not rolsuper and not rolcreaterole and not rolbypassrls from pg_roles where rolname='studio_attendance_writer')
  and not pg_has_role('authenticated','studio_attendance_writer','MEMBER'),'API callers cannot assume the restricted role');
select ok(not has_schema_privilege('studio_attendance_writer','studio_private','CREATE')
  and not has_schema_privilege('studio_attendance_writer','public','CREATE')
  and not has_any_column_privilege('studio_attendance_writer','public.attendance','UPDATE')
  and not has_column_privilege('studio_attendance_writer','public.attendance','member_id','SELECT')
  and not has_column_privilege('studio_attendance_writer','public.attendance','checked_in_at','SELECT,INSERT'),'writer can return the date without reading private links or overriding timestamps');
select ok(not has_table_privilege('authenticated','public.attendance','SELECT,DELETE')
  and not has_any_column_privilege('authenticated','public.attendance','INSERT,UPDATE')
  and not has_any_column_privilege('service_role','public.attendance','SELECT,INSERT,UPDATE'),'no broad table or direct application write grants');
select ok(not has_function_privilege('anon','public.record_attendance(uuid,uuid,date)','EXECUTE')
  and not has_function_privilege('service_role','public.record_attendance(uuid,uuid,date)','EXECUTE')
  and not has_function_privilege('anon','studio_private.record_attendance(uuid,uuid,date)','EXECUTE'),'anonymous and service roles cannot execute check-in');
select is((select array_agg(attendance_date order by checked_in_at) from public.attendance where member_id='6b030000-0000-4000-8000-000000000001'),
  array[date '2024-02-29',date '2024-03-01'],'check-ins around Karachi midnight produce distinct local dates');
select is((select attendance_date from public.attendance where member_id='6b030000-0000-4000-8000-000000000003'),date '2024-03-09','UTC March 10 remains March 9 before New York midnight');
select throws_ok($$insert into public.attendance (gym_id,member_id,timezone) values ('6b020000-0000-4000-8000-000000000002','6b030000-0000-4000-8000-000000000001','UTC')$$,'23503',null,'composite foreign key rejects a cross-gym link');
set local role authenticated;
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is(auth.uid(),'6b010000-0000-4000-8000-000000000001'::uuid,'authenticated SQL context resolves the fixture Admin');
select is((select count(attendance_date) from public.attendance),5::bigint,'Admin sees own gym history including archived customers');
select is((select count(visit.attendance_date) from public.attendance visit join public.members member on member.gym_id=visit.gym_id and member.id=visit.member_id where member.member_number ~* 'ATT-1'),2::bigint,'Admin can join only permitted member identity fields for search');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',date '2024-02-29'),'date_changed','stale or backdated expected date creates no visit');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date),'recorded','Admin checks in an active member');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date),'already_checked_in','duplicate request reports existing attendance');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000003',(statement_timestamp() at time zone 'Asia/Karachi')::date),'not_eligible','known foreign member ID cannot be recorded in Admin gym');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000007',(statement_timestamp() at time zone 'Asia/Karachi')::date),'not_eligible','archived member cannot be checked in');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000004','6b030000-0000-4000-8000-000000000008',(statement_timestamp() at time zone 'Asia/Karachi')::date),'not_eligible','gym without settings cannot record visits');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000002','6b030000-0000-4000-8000-000000000003',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'Admin cannot call check-in in another gym');
select throws_ok($$insert into public.attendance (gym_id,member_id,timezone) values ('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001','UTC')$$,'42501',null,'Admin cannot directly write attendance');
select throws_ok($$update public.attendance set checked_in_at=now(), gym_id='6b020000-0000-4000-8000-000000000002'$$,'42501',null,'timestamps and tenancy are protected');
select is((select count(attendance_date) from public.attendance where attendance_date=(statement_timestamp() at time zone 'Asia/Karachi')::date),1::bigint,'failed and duplicate submissions leave one attendance for today');
select ok((select checked_in_at between transaction_timestamp() and clock_timestamp() and timezone='Asia/Karachi'
  from public.attendance where attendance_date=(statement_timestamp() at time zone 'Asia/Karachi')::date),'saved timestamp and timezone are assigned by the database');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000002';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select is(auth.uid(),'6b010000-0000-4000-8000-000000000002'::uuid,'authenticated SQL context resolves the fixture Member');
select is((select count(attendance_date) from public.attendance where gym_id='6b020000-0000-4000-8000-000000000001'),3::bigint,'Member sees own active customer check-ins in gym A');
select is((select count(attendance_date) from public.attendance where gym_id='6b020000-0000-4000-8000-000000000002'),1::bigint,'Member with a separate link sees only own gym B history');
select is((select count(attendance_date) from public.attendance where member_id='6b030000-0000-4000-8000-000000000002'),0::bigint,'Member cannot retrieve another customer attendance');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'Member cannot record attendance even for their own ID');
select throws_ok($$delete from public.attendance$$,'42501',null,'Member cannot erase history');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000003';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false}';
select is((select count(attendance_date) from public.attendance),1::bigint,'another Member sees only their own rows');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000004';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000004","role":"authenticated","is_anonymous":false}';
select is((select count(attendance_date) from public.attendance),0::bigint,'Trainer cannot read attendance');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'Trainer cannot record attendance');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000005';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000005","role":"authenticated","is_anonymous":false}';
select is((select count(attendance_date) from public.attendance),0::bigint,'revoked Gym Admin cannot read attendance');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'revoked Gym Admin cannot record attendance');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000006';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000006","role":"authenticated","is_anonymous":false}';
select is((select count(attendance_date) from public.attendance),0::bigint,'suspended gym Admin cannot read attendance');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000003','6b030000-0000-4000-8000-000000000004',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'suspended gym Admin cannot record attendance');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000007';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000007","role":"authenticated","is_anonymous":false}';
select is((select count(attendance_date) from public.attendance),0::bigint,'revoked Member cannot read past attendance');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000008';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000008","role":"authenticated","is_anonymous":false}';
select is((select count(attendance_date) from public.attendance),0::bigint,'archived Member link does not grant attendance reads');
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":true}';
select is((select count(attendance_date) from public.attendance),0::bigint,'anonymous Auth Admin claims grant no reads');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'anonymous Auth Admin claims grant no writes');
set local request.jwt.claim.sub='';
set local "request.jwt.claims"='{}';
select is((select count(attendance_date) from public.attendance),0::bigint,'authenticated role without an Auth identity fails closed');
reset role;
set local role anon;
select throws_ok($$select attendance_date from public.attendance$$,'42501',null,'anonymous API role has no read access');
select throws_ok($$select public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',(statement_timestamp() at time zone 'Asia/Karachi')::date)$$,'42501',null,'anonymous API role has no RPC access');
reset role;
select is((select count(*) from public.attendance),8::bigint,'successful check-in leaves all seven historical rows intact');

insert into public.attendance (gym_id, member_id, timezone, checked_in_at) values
  ('6b020000-0000-4000-8000-000000000002','6b030000-0000-4000-8000-000000000003','America/New_York','2024-11-03 05:30:00+00');
select throws_ok($$
  insert into public.attendance (gym_id, member_id, timezone, checked_in_at) values
    ('6b020000-0000-4000-8000-000000000002','6b030000-0000-4000-8000-000000000003','America/New_York','2024-11-03 06:30:00+00')
$$,'23505',null,'both occurrences of the repeated New York hour belong to one attendance day');

update public.gym_settings set timezone = case
  when (statement_timestamp() at time zone 'Pacific/Kiritimati')::date <> (statement_timestamp() at time zone 'Asia/Karachi')::date
  then 'Pacific/Kiritimati' else 'Pacific/Honolulu' end
where gym_id='6b020000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub='6b010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"6b010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select results_eq($$
  select attendance_date, timezone, checked_in_at from public.attendance
    where member_id='6b030000-0000-4000-8000-000000000001' and checked_in_at<'2025-01-01T00:00:00Z'
    order by checked_in_at
$$,$$
  values (date '2024-02-29','Asia/Karachi'::text,'2024-02-29T18:59:59Z'::timestamptz),
         (date '2024-03-01','Asia/Karachi'::text,'2024-02-29T19:00:00Z'::timestamptz)
$$,'changing gym timezone preserves past dates, timezone snapshots and timestamps');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',
  (statement_timestamp() at time zone 'Asia/Karachi')::date),'date_changed','old day is rejected after crossing a date boundary through timezone settings');
select is(public.record_attendance('6b020000-0000-4000-8000-000000000001','6b030000-0000-4000-8000-000000000001',
  (select (statement_timestamp() at time zone timezone)::date from public.gym_settings where gym_id='6b020000-0000-4000-8000-000000000001')),
  'recorded','check-in uses the new timezone and day');
select ok(exists(select from public.attendance visit join public.gym_settings settings using (gym_id)
  where visit.member_id='6b030000-0000-4000-8000-000000000001' and visit.checked_in_at>=transaction_timestamp()
    and visit.timezone=settings.timezone and visit.attendance_date=(visit.checked_in_at at time zone settings.timezone)::date),
  'new visit stores the updated timezone and matching date');
select is((select count(attendance_date) from public.attendance
  where member_id='6b030000-0000-4000-8000-000000000001' and checked_in_at>=transaction_timestamp() and timezone='Asia/Karachi'),
  1::bigint,'existing visit remains on its original timezone after a new check-in');
reset role;
select * from finish();
rollback;
