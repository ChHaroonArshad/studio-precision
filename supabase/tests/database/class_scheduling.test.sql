begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.cid(n integer) returns uuid language sql immutable
as $$select ('82100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function pg_temp.class_actor(n integer, anonymous boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.cid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.cid(n),'role','authenticated','is_anonymous',anonymous)::text,true);
  return auth.uid();
end $$;
create function pg_temp.class_date() returns date language sql
as $$select (statement_timestamp() at time zone 'Pacific/Kiritimati')::date+1$$;
create function pg_temp.class_val(key text) returns uuid language sql
as $$select current_setting('class_test.'||key)::uuid$$;

insert into auth.users(id,email) select pg_temp.cid(n),'class-'||n||'@example.test' from generate_series(1,8) n;
insert into public.profiles(id,full_name,phone) values (pg_temp.cid(2),'QA Coach','Private staff data'),(pg_temp.cid(6),'Other Coach','Hidden staff data');
insert into public.gyms(id,name,slug,status) values
  (pg_temp.cid(10),'Class A','class-test-a','active'),(pg_temp.cid(20),'Class B','class-test-b','active');
insert into public.gym_members(gym_id,user_id,role,status)
select pg_temp.cid(g),pg_temp.cid(u),role,'active' from (values
  (10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(10,5,'member'),(10,6,'trainer'),
  (20,7,'gym_admin'),(20,8,'member')) f(g,u,role);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
select pg_temp.cid(10),'Pacific/Kiritimati','USD',jsonb_agg(jsonb_build_array('06:00','22:00')) from generate_series(1,7);
insert into public.members(id,gym_id,user_id,full_name,member_number)
select pg_temp.cid(m),pg_temp.cid(g),pg_temp.cid(u),'Class fixture '||m,'CL-'||m from (values (13,10,3),(14,10,4),(15,10,5),(28,20,8)) m(m,g,u);
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
values(pg_temp.cid(30),pg_temp.cid(10),'Class membership',1,100,'USD',2);
insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select pg_temp.cid(10),pg_temp.cid(m),pg_temp.cid(30),starts_on,'Class membership',1,100,'USD',2
from (values(13,pg_temp.class_date()-1),(14,pg_temp.class_date()-1),(15,(pg_temp.class_date()-interval '1 month')::date)) x(m,starts_on);

select is((select count(*) from pg_class where relrowsecurity and relnamespace='public'::regnamespace
  and relname in ('class_types','class_sessions','class_bookings')),3::bigint,'new class tables enforce RLS');
select ok(not has_any_column_privilege('authenticated','public.class_bookings','SELECT,INSERT,UPDATE')
  and not has_table_privilege('authenticated','public.class_sessions','DELETE')
  and not has_any_column_privilege('service_role','public.class_sessions','SELECT,INSERT,UPDATE')
  and not has_schema_privilege('studio_class_operator','studio_private','CREATE')
  and not pg_has_role('authenticated','studio_class_operator','MEMBER'),'ordinary users have only explicitly authorized RPCs');

set local role authenticated;
select is(pg_temp.class_actor(1),pg_temp.cid(1),'Admin identity verified');
select is(public.save_class_type(pg_temp.cid(10),null,null,'Studio Mobility','Move steadily',45,1,pg_temp.cid(2),true),'saved','Admin creates class type');
select is(public.save_class_type(pg_temp.cid(10),null,null,'Invalid instructor','',30,12,pg_temp.cid(6+2),true),'trainer_unavailable','wrong-role instructor is refused');
select throws_ok($$select id from public.class_types$$,'42501',null,'Admin cannot bypass approved RPC reads');
select set_config('class_test.type',public.class_board(pg_temp.cid(10),'upcoming',0)->'types'->0->>'id',true) is not null;
select throws_ok($$select public.save_class_session(pg_temp.cid(10),null,null,pg_temp.class_val('type'),1,pg_temp.class_date()+time '05:59',1)$$,
  '22008',null,'start before gym opening rejected');
select throws_ok($$select public.save_class_session(pg_temp.cid(10),null,null,pg_temp.class_val('type'),1,pg_temp.class_date()+time '21:30',1)$$,
  '22008',null,'end after gym closing rejected');
select is(public.save_class_session(pg_temp.cid(10),null,null,pg_temp.class_val('type'),1,pg_temp.class_date()+time '06:00',2),
  'saved','Admin publishes two weekly sessions in gym-local time');
select set_config('class_test.session',public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions'->0->>'id',true) is not null;
select set_config('class_test.future',public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions'->1->>'id',true) is not null;
select is((public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions'->0->>'starts_at')::timestamptz,
  (pg_temp.class_date()+time '06:00') at time zone 'Pacific/Kiritimati','local scheduling crosses UTC day correctly');
select throws_ok($$select public.save_class_session(pg_temp.cid(10),null,null,pg_temp.class_val('type'),1,pg_temp.class_date()+time '06:30',1)$$,
  '23P01',null,'overlapping instructor time rejected');
select is(public.save_class_session(pg_temp.cid(10),pg_temp.class_val('future'),1,pg_temp.class_val('type'),1,pg_temp.class_date()+7+time '07:00',1),
  'saved','unbooked future session can be edited');
select is(public.save_class_session(pg_temp.cid(10),pg_temp.class_val('future'),1,pg_temp.class_val('type'),1,pg_temp.class_date()+7+time '09:00',1),
  'stale','stale edit token cannot overwrite session');
select throws_ok($$select public.save_class_session(pg_temp.cid(10),null,null,pg_temp.class_val('type'),1,pg_temp.class_date()+time '07:00',2)$$,
  '23P01',null,'conflict in a later weekly occurrence rejects the series');
select is(jsonb_array_length(public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions'),2,'failed weekly batch leaves no partial dates');
select is(public.save_class_type(pg_temp.cid(10),pg_temp.class_val('type'),1,'Changed Mobility','New defaults',60,3,pg_temp.cid(2),true),
  'saved','Admin can update class type defaults');
select is(public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions'->0->>'title','Studio Mobility','published session keeps original title and defaults');

select is(pg_temp.class_actor(3),pg_temp.cid(3),'Member identity verified');
select is(public.class_board(pg_temp.cid(10),'upcoming',0)->'types','[]'::jsonb,'Member cannot see catalogue administration');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(100),null),'booked','eligible Member books a seat');
select set_config('class_test.booking',public.class_board(pg_temp.cid(10),'mine',0)->'sessions'->0->'own_booking'->>'id',true) is not null;
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(100),null),'unchanged','exact booking retry is safe');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(101),null),'already_booked','distinct request cannot produce duplicate seat');
select throws_ok($$select public.class_roster(pg_temp.cid(10),pg_temp.class_val('session'))$$,'42501',null,'Member cannot read roster');
select throws_ok($$update public.class_bookings set cancelled_at=now()$$,'42501',null,'no direct cancellation');
select is(pg_temp.class_actor(4),pg_temp.cid(4),'Another Member identity verified');
select is(public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions'->0->'own_booking','null'::jsonb,'Member cannot see another booking identifier');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(102),null),'full','last seat cannot be exceeded');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,null,pg_temp.class_val('booking')),'stale','Member cannot cancel another booking');
select is(pg_temp.class_actor(5),pg_temp.cid(5),'Expired Member identity verified');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(103),null),'not_eligible','expiry date is exclusive in gym timezone');
select is(pg_temp.class_actor(3),pg_temp.cid(3),'Original Member identity verified');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,null,pg_temp.class_val('booking')),'booking_cancelled','own cancellation releases seat');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(100),null),'unchanged','cancelled request cannot replay into a reservation');
select is(pg_temp.class_actor(4),pg_temp.cid(4),'Replacement Member identity verified');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.cid(102),null),'booked','released seat is bookable');
select is(pg_temp.class_actor(2),pg_temp.cid(2),'Trainer identity verified');
select is(jsonb_array_length(public.class_roster(pg_temp.cid(10),pg_temp.class_val('session'))->'bookings'),2,'roster preserves earlier cancelled booking');
select ok(not (public.class_roster(pg_temp.cid(10),pg_temp.class_val('session'))->'bookings'->0 ? 'user_id'),'roster excludes identity links and private information');
select throws_ok($$select public.cancel_class_session(pg_temp.cid(10),pg_temp.class_val('session'),1)$$,'42501',null,'Trainer cannot cancel sessions');
select is(pg_temp.class_actor(6),pg_temp.cid(6),'Different Trainer identity verified');
select is(public.class_board(pg_temp.cid(10),'upcoming',0)->'sessions','[]'::jsonb,'Trainer sees only own sessions');
select throws_ok($$select public.class_roster(pg_temp.cid(10),pg_temp.class_val('session'))$$,'42501',null,'other Trainer cannot read the roster');
select is(pg_temp.class_actor(7),pg_temp.cid(7),'Other gym Admin identity verified');
select throws_ok($$select public.class_board(pg_temp.cid(10),'upcoming',0)$$,'42501',null,'cross-gym board blocked');
select throws_ok($$select public.class_roster(pg_temp.cid(10),pg_temp.class_val('session'))$$,'42501',null,'cross-gym roster blocked');
select is(pg_temp.class_actor(1),pg_temp.cid(1),'Original Gym Admin identity verified');
select is(public.save_class_session(pg_temp.cid(10),pg_temp.class_val('session'),1,pg_temp.class_val('type'),2,pg_temp.class_date()+time '08:00',1),
  'has_history','session with bookings cannot be edited');
select is(public.cancel_class_session(pg_temp.cid(10),pg_temp.class_val('session'),1),'class_cancelled','Gym Admin cancels booked class');
select is(public.class_roster(pg_temp.cid(10),pg_temp.class_val('session'))->'bookings'->1->>'status','Class cancelled','class cancellation preserves original booking');
select is(pg_temp.class_actor(4),pg_temp.cid(4),'Booked Member identity verified');
select is(public.class_board(pg_temp.cid(10),'mine',0)->'sessions'->0->>'status','Cancelled','Member sees cancelled session in history');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('session'),2,pg_temp.cid(110),null),'closed','cancelled class rejects booking');
reset role;
update public.gym_members set status='revoked' where gym_id=pg_temp.cid(10) and user_id in (pg_temp.cid(2),pg_temp.cid(4));
set local role authenticated;
select throws_ok($$select public.class_board(pg_temp.cid(10),'mine',0)$$,'42501',null,'revoked Member cannot read booking history');
select is(pg_temp.class_actor(2),pg_temp.cid(2),'Revoked Trainer claim persisted');
select throws_ok($$select public.class_board(pg_temp.cid(10),'history',0)$$,'42501',null,'revoked Trainer loses schedule access');
select is(pg_temp.class_actor(3),pg_temp.cid(3),'Active Member identity verified');
select is(public.change_class_booking(pg_temp.cid(10),pg_temp.class_val('future'),2,pg_temp.cid(111),null),'trainer_unavailable','new bookings are blocked when instructor is revoked');
select is(pg_temp.class_actor(3,true),pg_temp.cid(3),'Anonymous Auth JWT has a subject');
select throws_ok($$select public.class_board(pg_temp.cid(10),'upcoming',0)$$,'42501',null,'Supabase anonymous Auth is denied');
reset role;
update public.gyms set status='suspended' where id=pg_temp.cid(10);
set local role authenticated;
select is(pg_temp.class_actor(1),pg_temp.cid(1),'Suspended gym Admin claim is verified');
select throws_ok($$select public.cancel_class_session(pg_temp.cid(10),pg_temp.class_val('future'),2)$$,'42501',null,'suspended gym denies mutations');
set local role anon;
select throws_ok($$select public.class_board(pg_temp.cid(10),'upcoming',0)$$,'42501',null,'guest callers have no RPC execution');
reset role;
select * from finish();
rollback;
