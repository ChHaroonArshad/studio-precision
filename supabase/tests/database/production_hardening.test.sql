begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();

select ok(not exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef),'no application SECURITY DEFINER function is exposed in public');
select ok(not exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='studio_private' and p.prosecdef
    and not coalesce('search_path=""'=any(p.proconfig),false)),'every private definer locks its search path');
select ok(not exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where n.nspname='studio_private' and p.prosecdef and a.grantee=0 and a.privilege_type='EXECUTE'),
  'private definer functions revoke default PUBLIC execute');

create function pg_temp.hid(n int) returns uuid language sql immutable as $$
  select ('46300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.h_actor(n int) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.hid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.hid(n),'role','authenticated','is_anonymous',false)::text,true);
  return auth.uid();
end
$$;
create function pg_temp.first_sunday(m int) returns date language sql stable as $$
  select first_day + (7-extract(dow from first_day)::int)%7
  from (select make_date(extract(year from current_date)::int+1,m,1) as first_day) d
$$;
create function pg_temp.schedule(wall timestamp, occurrence text) returns text language sql as $$
  select public.save_class_session(pg_temp.hid(10),null,null,pg_temp.hid(30),1,wall,1,occurrence)
$$;

insert into auth.users(id,email) select pg_temp.hid(n),'hardening-'||n||'@example.test' from generate_series(1,5) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.hid(10),'Clock Studio','hardening-clock','active'),(pg_temp.hid(20),'Other Studio','hardening-other','active');
insert into public.gym_members(gym_id,user_id,role,status)
  select pg_temp.hid(g),pg_temp.hid(u),r,'active'
  from (values(10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(20,5,'gym_admin')) f(g,u,r);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.hid(10),'America/New_York','USD','[["00:00","23:59"],["00:00","23:59"],["00:00","23:59"],["00:00","23:59"],["00:00","23:59"],["00:00","23:59"],["00:00","23:59"]]'),
  (pg_temp.hid(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.hid(13),pg_temp.hid(10),pg_temp.hid(3),'H-13','Synthetic A'),
  (pg_temp.hid(14),pg_temp.hid(10),pg_temp.hid(4),'H-14','Synthetic B');
insert into public.class_types(id,gym_id,trainer_id,title,description,duration_minutes,capacity)
  values (pg_temp.hid(30),pg_temp.hid(10),pg_temp.hid(2),'Clock class','',30,1);
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
  select pg_temp.hid(id),pg_temp.hid(10),pg_temp.hid(30),pg_temp.hid(2),'Coach','Clock class','','America/New_York',
    now()+offset_hours*interval '1 hour',now()+offset_hours*interval '1 hour'+interval '30 minutes',1
  from (values(40,24),(41,-24),(42,26)) f(id,offset_hours);
insert into public.class_bookings(id,gym_id,session_id,member_id,request_id,booked_at)
  select pg_temp.hid(id),pg_temp.hid(10),pg_temp.hid(session),pg_temp.hid(member),pg_temp.hid(id+100),now()-interval '2 days'
  from (values(50,40,13),(51,41,13),(52,42,14)) f(id,session,member);
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.hid(70),pg_temp.hid(10),'Monthly',1,1700,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.hid(term),pg_temp.hid(10),pg_temp.hid(member),pg_temp.hid(70),(now() at time zone 'America/New_York')::date-2,'Monthly',1,1700,'USD',2
  from (values(71,13),(72,14)) f(term,member);

select is(cardinality(studio_private.class_wall_instants('2026-04-05 01:45','Australia/Lord_Howe')),2,'half-hour repeated time is found');
select is(cardinality(studio_private.class_wall_instants('2026-10-04 02:15','Australia/Lord_Howe')),0,'half-hour gap is rejected');
set local role authenticated;
select is(pg_temp.h_actor(1),pg_temp.hid(1),'active gym Admin identity verified');
select throws_ok($$select pg_temp.schedule(pg_temp.first_sunday(3)+interval '7 days 2 hours 15 minutes',null)$$,
  '22007',null,'New York spring gap rejected');
select throws_ok($$select pg_temp.schedule(pg_temp.first_sunday(11)+interval '1 hour 15 minutes',null)$$,
  'P1301',null,'New York repeated time requires explicit occurrence');
select throws_ok($$select public.save_class_session(pg_temp.hid(10),null,null,pg_temp.hid(30),1,
  pg_temp.first_sunday(11)+interval '1 hour 15 minutes',1)$$,'P1301',null,'legacy API cannot bypass occurrence validation');
select is(pg_temp.schedule(pg_temp.first_sunday(11)+interval '1 hour 15 minutes','earlier'),'saved','earlier instant saved');
select is(pg_temp.schedule(pg_temp.first_sunday(11)+interval '1 hour 15 minutes','later'),'saved','later instant saved separately');
select throws_ok($$update public.class_bookings set cancellation_reason='member_archived'$$,'42501',null,'authenticated callers cannot forge cancellation reasons');
reset role;
select is((select max(starts_at)-min(starts_at) from public.class_sessions where starts_at>(pg_temp.first_sunday(11)::timestamp at time zone 'UTC')),
  interval '1 hour','repeated wall time stores distinct UTC instants');
update public.gym_settings set timezone='Asia/Karachi' where gym_id=pg_temp.hid(10);
set local role authenticated;
select is(pg_temp.schedule(pg_temp.first_sunday(6)+interval '14 hours',null),'saved','ordinary Asia/Karachi scheduling needs no occurrence choice');
reset role;
select is((select starts_at from public.class_sessions where timezone='Asia/Karachi'),
  (pg_temp.first_sunday(6)+interval '9 hours') at time zone 'UTC','Asia/Karachi UTC conversion is exact');

update public.gym_members set status='revoked' where gym_id=pg_temp.hid(10) and user_id=pg_temp.hid(3);
select is((select cancellation_reason from public.class_bookings where id=pg_temp.hid(50)),'membership_revoked','authorization revocation releases a future seat');
select is((select cancelled_at from public.class_bookings where id=pg_temp.hid(51)),null,'completed reservation remains unchanged');
update public.members set status='archived' where id=pg_temp.hid(14);
select is((select cancellation_reason from public.class_bookings where id=pg_temp.hid(52)),'member_archived','archival records its own reason');
update public.members set status='active' where id=pg_temp.hid(14);
update public.gym_members set status='active' where gym_id=pg_temp.hid(10) and user_id=pg_temp.hid(3);
select is((select count(*)::int from public.class_bookings where id in(pg_temp.hid(50),pg_temp.hid(52)) and cancelled_at is not null),2,
  'restoration never revives released reservations');
set local role authenticated;
select is(pg_temp.h_actor(4),pg_temp.hid(4),'second Member verified');
select is(public.change_class_booking(pg_temp.hid(10),pg_temp.hid(40),1,pg_temp.hid(160),null),'booked','released capacity becomes available');
select throws_ok($$select public.recognize_billing_obligation(pg_temp.hid(10),pg_temp.hid(72))$$,'42501',null,'Member cannot create an obligation');
select throws_ok($$select public.billing_workspace(pg_temp.hid(10),'unbilled','')$$,'42501',null,'Member cannot browse unbilled terms');
select is(pg_temp.h_actor(1),pg_temp.hid(1),'billing Admin verified');
select is(public.recognize_billing_obligation(pg_temp.hid(10),pg_temp.hid(71)),'recognized','explicit agreement creates obligation only');
select is((public.gym_report(pg_temp.hid(10))->'money'->0->>'outstanding'),'1700','unbilled term does not contribute to the report');
select is((public.gym_report(pg_temp.hid(10),current_date-4,(now() at time zone 'Asia/Karachi')::date-1)->'money'),'[]'::jsonb,
  'explicit confirmation is never reported as debt before recognition');
reset role;
select is((select count(*)::int from public.payment_entries where gym_id=pg_temp.hid(10)),0,'recognition generates no receipts or payment');

insert into studio_private.operation_budgets(actor,operation,minute,used)
  values(pg_temp.hid(1),'report',date_trunc('minute',clock_timestamp())+interval '1 minute',30)
  on conflict(actor,operation) do update set minute=excluded.minute,used=excluded.used;
set local role authenticated;
select is(pg_temp.h_actor(1),pg_temp.hid(1),'budget applies to the same verified actor');
select is(public.gym_report(pg_temp.hid(10))->>'kind','limited','exhausted budget blocks direct report RPC');
select throws_ok($$select studio_private.gym_report_aggregate(pg_temp.hid(10),null,null)$$,'42501',null,'unmetered report unavailable to ordinary caller');
select throws_ok($$update studio_private.operation_budgets set used=1$$,'42501',null,'authenticated callers cannot reset budgets');
select is(pg_temp.h_actor(5),pg_temp.hid(5),'unrelated Admin verified');
select is(public.gym_report(pg_temp.hid(20))->>'kind','ready','independent tenant and actor retain own budget');
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb ||
  '{"amr":[{"method":"recovery","timestamp":1}]}'::jsonb)::text, true);
select is(auth.uid(),pg_temp.hid(5),'recovery fixture retains the authenticated subject');
select is((select count(gym_id) from public.gym_members),0::bigint,'recovery session cannot read the tenant membership');
select throws_ok($$select public.gym_report(pg_temp.hid(20))$$,'42501',null,'recovery session cannot run a Gym Admin report');
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb ||
  '{"amr":["recovery"]}'::jsonb)::text, true);
select throws_ok($$select public.billing_workspace(pg_temp.hid(20),'ledger','')$$,'42501',null,'string-form recovery cannot read billing');
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb ||
  '{"amr":"recovery"}'::jsonb)::text, true);
select is((select count(id) from public.gyms),0::bigint,'malformed authentication methods fail closed');
select is(pg_temp.h_actor(5),pg_temp.hid(5),'restore ordinary authenticated claims');
select is(public.gym_report(pg_temp.hid(20))->>'kind','ready','ordinary session retains its authorized tenant role');
reset role;
select * from finish();
rollback;
