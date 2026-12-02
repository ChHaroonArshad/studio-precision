begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.rid(n integer) returns uuid language sql immutable
as $$select ('82500000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function pg_temp.report_actor(n integer,anonymous boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.rid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.rid(n),'role','authenticated','is_anonymous',anonymous)::text,true);
  return auth.uid();
end $$;
create function pg_temp.report() returns jsonb language sql stable
as $$select public.gym_report(pg_temp.rid(10),'2026-05-10','2026-05-15')$$;

insert into auth.users(id,email) select pg_temp.rid(n),'report-'||n||'@example.test' from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.rid(10),'Report A','report-test-a','active'),(pg_temp.rid(20),'Report B','report-test-b','active'),
  (pg_temp.rid(30),'Unconfigured gym','report-test-unconfigured','active');
insert into public.gym_members(gym_id,user_id,role,status)
select pg_temp.rid(g),pg_temp.rid(u),role,'active' from (values
  (10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(20,4,'gym_admin'),(30,5,'gym_admin'),(10,7,'gym_admin')) f(g,u,role);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.rid(10),'Pacific/Kiritimati','USD','[null,null,null,null,null,null,null]'),
  (pg_temp.rid(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,full_name,member_number,user_id)
select pg_temp.rid(m),pg_temp.rid(g),'Private member '||m,'R-'||m,
  case when m=11 then pg_temp.rid(3) end from (values (11,10),(12,10),(13,10),(14,10),(21,20)) f(m,g);
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
values(pg_temp.rid(55),pg_temp.rid(10),'Studio plan',1,1000,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select pg_temp.rid(id),pg_temp.rid(10),pg_temp.rid(member),pg_temp.rid(55),case when previous is not null then pg_temp.rid(previous) end,
  starts_on::date,'Studio plan',1,1000,'USD',2 from (values
  (61,11,null,'2026-04-14'),(62,11,61,'2026-05-14'),(63,12,null,'2026-04-15'),(64,13,null,'2026-05-20'),(65,14,null,'2026-04-01'))
  f(id,member,previous,starts_on);

insert into public.attendance(gym_id,member_id,timezone,checked_in_at) values
  (pg_temp.rid(10),pg_temp.rid(11),'Pacific/Kiritimati','2026-05-10T11:50Z'),
  (pg_temp.rid(10),pg_temp.rid(12),'Pacific/Kiritimati','2026-05-15T09:59Z'),
  (pg_temp.rid(10),pg_temp.rid(12),'Pacific/Kiritimati','2026-05-15T10:00Z'),
  (pg_temp.rid(20),pg_temp.rid(21),'UTC','2026-05-11T10:00Z');
insert into public.trainer_assignments(gym_id,member_id,trainer_id,assigned_at,ended_at) values
  (pg_temp.rid(10),pg_temp.rid(11),pg_temp.rid(2),'2026-05-10T04:00Z',null),
  (pg_temp.rid(10),pg_temp.rid(12),pg_temp.rid(2),'2026-05-01T04:00Z','2026-05-15T08:00Z');
insert into public.workout_templates(id,gym_id,author_id,name,notes)
values(pg_temp.rid(71),pg_temp.rid(10),pg_temp.rid(2),'Synthetic training','');
insert into public.workout_assignments(gym_id,member_id,template_id,template_revision,request_id,scheduled_on,timezone,title,notes,prescription,assigned_at,completed_at)
values(pg_temp.rid(10),pg_temp.rid(11),pg_temp.rid(71),1,pg_temp.rid(72),'2026-05-10','Pacific/Kiritimati','Synthetic session','','[{}]',
  '2026-05-09T01:00Z','2026-05-10T11:30Z');

insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id)
values(pg_temp.rid(74),pg_temp.rid(10),'Report class','',45,10,pg_temp.rid(2));
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity,cancelled_at)
values
  (pg_temp.rid(75),pg_temp.rid(10),pg_temp.rid(74),pg_temp.rid(2),'Coach','Report class','','Pacific/Kiritimati',
    '2026-05-11T17:00Z','2026-05-11T17:45Z',10,null),
  (pg_temp.rid(76),pg_temp.rid(10),pg_temp.rid(74),pg_temp.rid(2),'Coach','Report class','','Pacific/Kiritimati',
    '2026-05-12T17:00Z','2026-05-12T17:45Z',10,'2026-05-11T15:00Z');
insert into public.class_bookings(gym_id,session_id,member_id,request_id,booked_at,cancelled_at,cancellation_reason) values
  (pg_temp.rid(10),pg_temp.rid(75),pg_temp.rid(11),pg_temp.rid(81),'2026-05-10T04:00Z',null,null),
  (pg_temp.rid(10),pg_temp.rid(75),pg_temp.rid(12),pg_temp.rid(82),'2026-05-10T04:00Z','2026-05-11T16:00Z','member_archived'),
  (pg_temp.rid(10),pg_temp.rid(76),pg_temp.rid(11),pg_temp.rid(83),'2026-05-10T05:00Z',null,null);

insert into studio_private.billing_obligations(gym_id,member_id,term_id,recognized_on,recognized_by,source)
  select gym_id,member_id,id,'2026-01-01',pg_temp.rid(1),'admin_confirmation'
  from public.membership_assignments where gym_id=pg_temp.rid(10) and starts_on<='2026-05-15';

insert into public.payment_entries(id,gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,reference,memo,
  reversal_of,recorded_by,recorded_on,timezone)
select pg_temp.rid(id),pg_temp.rid(10),pg_temp.rid(11),pg_temp.rid(62),pg_temp.rid(id+100),id,amount,method,reference,'Private memo',
  case when reversal is not null then pg_temp.rid(reversal) end,pg_temp.rid(1),day::date,'Pacific/Kiritimati'
from (values (91,100,'cash',null,null,'2026-04-29'),(92,250,'cash',null,null,'2026-05-14'),
  (93,200,'bank_transfer','QA-REFERENCE',null,'2026-05-14'),(94,200,'bank_transfer',null,93,'2026-05-15'))
  f(id,amount,method,reference,reversal,day);

select ok(not has_any_column_privilege('studio_report_reader','public.payment_entries','INSERT,UPDATE')
  and not has_column_privilege('studio_report_reader','public.payment_entries','memo','SELECT')
  and not has_column_privilege('studio_report_reader','public.payment_entries','reference','SELECT')
  and not pg_has_role('authenticated','studio_report_reader','MEMBER')
  and not has_schema_privilege('studio_report_reader','studio_private','CREATE'),'aggregation role cannot read private payment fields or write');
set local role authenticated;
select is(pg_temp.report_actor(1),pg_temp.rid(1),'Gym Admin identity verified');
select is(pg_temp.report()->'membership','{"active":1,"expired":2,"upcoming":1,"renewals":1}'::jsonb,
  'one status per member, expiry is exclusive, and renewal starts count in period');
select is(pg_temp.report()->'plans','[{"plan_name":"Studio plan","members":1}]'::jsonb,'distribution includes only active term snapshots');
select is((pg_temp.report()->>'attendance')::int,2,'next gym day and foreign tenant visits excluded');
select is((pg_temp.report()->'trend'->1->>'attendance')::int,1,'UTC evening visit lands on next gym-local day');
select is(pg_temp.report()->'workouts','{"scheduled":1,"completed":1}'::jsonb,'workout schedules and completions are distinct');
select is((pg_temp.report()->'trend'->1->>'completions')::int,1,'completion trend uses captured gym timezone');
select is(pg_temp.report()->'trainers','{"active":1,"coaches":1,"started":1,"ended":1}'::jsonb,'assignment history assessed at period close');
select is(pg_temp.report()->'classes',
  '{"sessions":2,"class_cancelled":1,"completed":1,"capacity":10,"bookings":3,"member_cancelled":1,"class_cancelled_seats":1,"occupied":1}'::jsonb,
  'completed session capacity excludes cancellations while booking history remains');
select is(pg_temp.report()->'money'->0,
  '{"currency":"USD","digits":2,"gross":"450","reversed":"200","net":"250","cash":"250","bank":"200","reversal_count":1,"billed":"4000","outstanding":"3650","terms":4,"partial":1,"settled":0}'::jsonb,
  'billing totals separate cash, bank, reversals, and exact as-of obligations');
select is(public.gym_report(pg_temp.rid(10),'2026-05-15','2026-05-15')->'money'->0->>'net','-200','period with reversal only shows negative net');
select is(public.gym_report(pg_temp.rid(10),'2026-05-14','2026-05-14')->'money'->0->>'outstanding','3450','prior as-of report excludes later reversals');
select is(jsonb_array_length(public.gym_report(pg_temp.rid(10),'2026-01-01','2026-05-15')->'trend'),20,'long period groups into bounded reporting weeks');
select ok(pg_temp.report()::text not like '%Private member%' and pg_temp.report()::text not like '%QA-REFERENCE%'
  and pg_temp.report()::text not like '%Private memo%','aggregate response excludes customer identity, payment reference, and note fields');
select throws_ok($$select public.gym_report(pg_temp.rid(10),'2020-01-01','2026-05-15')$$,'22023',null,'overlong reports denied');
select throws_ok($$select public.gym_report(pg_temp.rid(10),'2026-05-15','2026-05-10')$$,'22023',null,'reversed date ranges denied');
select throws_ok($$select public.gym_report(pg_temp.rid(10),null,'infinity')$$,'22023',null,'unbounded dates denied');
select throws_ok($$select public.gym_report(pg_temp.rid(20))$$,'42501',null,'cross-gym reports denied');
select is(pg_temp.report_actor(2),pg_temp.rid(2),'Trainer identity verified');
select throws_ok($$select public.gym_report(pg_temp.rid(10))$$,'42501',null,'Trainer reports denied');
select is(pg_temp.report_actor(3),pg_temp.rid(3),'Member identity verified');
select throws_ok($$select public.gym_report(pg_temp.rid(10))$$,'42501',null,'Member reports denied');
select is(pg_temp.report_actor(4),pg_temp.rid(4),'Other gym Admin identity verified');
select is((public.gym_report(pg_temp.rid(20),'2026-05-10','2026-05-15')->>'attendance')::int,1,'second gym sees only own totals');
select is(pg_temp.report_actor(5),pg_temp.rid(5),'Unconfigured gym Admin identity verified');
select is(public.gym_report(pg_temp.rid(30)), '{"kind":"unconfigured"}'::jsonb,'timezone required');
select is(pg_temp.report_actor(1,true),pg_temp.rid(1),'Anonymous Auth claim has a subject');
select throws_ok($$select public.gym_report(pg_temp.rid(10))$$,'42501',null,'anonymous Auth denied');
reset role;
update public.gym_members set status='revoked' where gym_id=pg_temp.rid(10) and user_id=pg_temp.rid(7);
set local role authenticated;
select is(pg_temp.report_actor(7),pg_temp.rid(7),'Revoked Admin claim persisted');
select throws_ok($$select public.gym_report(pg_temp.rid(10))$$,'42501',null,'revoked Admin denied');
reset role;
update public.gyms set status='suspended' where id=pg_temp.rid(10);
set local role authenticated;
select is(pg_temp.report_actor(1),pg_temp.rid(1),'Suspended gym Admin claim verified');
select throws_ok($$select public.gym_report(pg_temp.rid(10))$$,'42501',null,'suspended gym report denied');
set local role anon;
select throws_ok($$select public.gym_report(pg_temp.rid(10))$$,'42501',null,'guest report denied');
reset role;
select * from finish();
rollback;
