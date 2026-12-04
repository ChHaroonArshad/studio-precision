begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.cid(n int) returns uuid language sql immutable as $$
  select ('84400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.c_actor(n int,recovery boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.cid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.cid(n),'role','authenticated',
    'amr',case when recovery then '["recovery"]'::jsonb else '["password"]'::jsonb end)::text,true);
  return auth.uid();
end $$;

grant studio_communication_owner,studio_communication_worker,studio_online_ingest to current_user with inherit true,set false;

insert into auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at)
  select pg_temp.cid(n),'communications-'||n||'@example.test',now(),'+12025550123',case when n=3 then now() end
  from generate_series(1,6) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.cid(10),'Communications A','communications-a','active'),(pg_temp.cid(20),'Communications B','communications-b','active');
insert into public.gym_members(gym_id,user_id,role,status)
  select pg_temp.cid(g),pg_temp.cid(u),r,'active'
  from (values(10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(20,5,'gym_admin'),(20,6,'member')) f(g,u,r);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.cid(10),'America/New_York','USD','[null,null,null,null,null,null,null]'),
  (pg_temp.cid(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name)
  select pg_temp.cid(id),pg_temp.cid(g),pg_temp.cid(u),'COMM-'||id,'Synthetic Member'
  from (values(13,10,3),(14,10,4),(26,20,6)) f(id,g,u);
insert into studio_private.communication_channels values(pg_temp.cid(10),'email',true),(pg_temp.cid(10),'whatsapp',true);

select ok(not has_table_privilege('authenticated','studio_private.communication_events','select'),'inbox storage is private');
select ok(not has_table_privilege('studio_communication_worker','studio_private.communication_deliveries','update'),'worker cannot write the queue directly');
select ok(not has_function_privilege('authenticated','studio_private.comm_callback(uuid,uuid,uuid,boolean)','execute'),'callback is unavailable through the user role');
select is((select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='studio_private' and c.relname like 'communication_%' and c.relrowsecurity),7::bigint,'all communication stores enforce RLS');
select is(studio_private.comm_quiet_until('America/New_York','2026-11-01 05:45Z','21:00','01:30'),
  '2026-11-01 06:30Z'::timestamptz,'quiet hours use the later repeated end time');
select is(studio_private.comm_quiet_until('America/New_York','2026-03-08 07:05Z','21:00','02:30'),
  '2026-03-08 07:30Z'::timestamptz,'quiet hours conservatively extend through a spring gap');
select is(studio_private.comm_quiet_until('Asia/Karachi','2026-12-03 19:00Z','21:00','08:00'),
  '2026-12-04 03:00Z'::timestamptz,'overnight quiet period uses the gym local date');

set local role authenticated;
select is(pg_temp.c_actor(1),pg_temp.cid(1),'gym admin active');
select ok(public.communication_save_rules(pg_temp.cid(10),array[7,3,1]::smallint[],array[1440,60]::smallint[],true,'00:00','00:00'),
  'admin saves bounded reminder intervals');
select throws_ok($$select public.communication_save_rules(pg_temp.cid(10),array[31]::smallint[],array[60]::smallint[],false,'00:00','00:00')$$,
  '22023',null,'invalid intervals fail closed');
select is(pg_temp.c_actor(3),pg_temp.cid(3),'member active');
select ok(public.communication_preference(pg_temp.cid(10),'email','service',true),'verified email can opt into service messages');
select ok(public.communication_preference(pg_temp.cid(10),'email','service',true),'unchanged consent is idempotent');
select ok(public.communication_preference(pg_temp.cid(10),'whatsapp','marketing',true),'promotional consent is separate');
select throws_ok($$select public.communication_admin(pg_temp.cid(10),0,false)$$,'42501',null,'member cannot read the operations workspace');
select throws_ok($$select public.communication_resend(pg_temp.cid(10),pg_temp.cid(999))$$,'42501',null,'member cannot resend');
select is(pg_temp.c_actor(4),pg_temp.cid(4),'second member active');
select ok(not public.communication_preference(pg_temp.cid(10),'sms','service',true),'a phone without verification cannot opt in');
reset role;
select is((select count(*) from studio_private.communication_consent_log),2::bigint,'only explicit changes are retained in consent history');

insert into public.trainer_assignments(id,gym_id,member_id,trainer_id) values(pg_temp.cid(30),pg_temp.cid(10),pg_temp.cid(13),pg_temp.cid(2));
select ok(not studio_private.comm_enqueue(pg_temp.cid(10),pg_temp.cid(3),'member','trainer_assigned',pg_temp.cid(30),'assignment',pg_temp.cid(13)),
  'the same source occurrence cannot enqueue twice');
select ok(not studio_private.comm_enqueue(pg_temp.cid(10),pg_temp.cid(6),'member','trainer_assigned',pg_temp.cid(30),'assignment',pg_temp.cid(13)),
  'cross-tenant target is rejected');
select is((select count(*) from studio_private.communication_deliveries where channel<>'in_app'),1::bigint,'marketing opt-in cannot authorize service WhatsApp');

set local role authenticated;
select is(pg_temp.c_actor(2),pg_temp.cid(2),'assigned trainer active');
select is(public.communication_inbox(pg_temp.cid(10),'trainer',0)->>'unread','1','trainer receives the assignment');
select is(pg_temp.c_actor(4),pg_temp.cid(4),'other member active');
select is(public.communication_inbox(pg_temp.cid(10),'member',0)->>'unread','0','other member receives no assignment');
select throws_ok($$select public.communication_inbox(pg_temp.cid(20),'member',0)$$,'42501',null,'inbox cannot cross gyms');
select is(pg_temp.c_actor(3,true),pg_temp.cid(3),'recovery identity retains a subject');
select throws_ok($$select public.communication_inbox(pg_temp.cid(10),'member',0)$$,'42501',null,'recovery cannot read inbox');
select throws_ok($$select public.communication_preference(pg_temp.cid(10),'email','service',false)$$,'42501',null,'recovery cannot alter consent');
reset role;
select set_config('test.communication_event',(select id::text from studio_private.communication_events
  where recipient=pg_temp.cid(3) and kind='trainer_assigned'),true);
set local role authenticated;
select is(pg_temp.c_actor(4),pg_temp.cid(4),'second member active again');
select ok(not public.communication_mark(pg_temp.cid(10),'member',current_setting('test.communication_event')::uuid),'other member cannot mark a specific event');
select is(pg_temp.c_actor(3),pg_temp.cid(3),'original recipient active');
select is(public.communication_inbox(pg_temp.cid(10),'member',0)->>'unread','1','recipient sees one unread update');
select ok(public.communication_mark(pg_temp.cid(10),'member',current_setting('test.communication_event')::uuid),'recipient can mark the event');
select ok(not public.communication_mark(pg_temp.cid(10),'member',current_setting('test.communication_event')::uuid),'retry reports that the existing read status did not change');
select is(public.communication_inbox(pg_temp.cid(10),'member',0)->>'unread','0','read count follows stored state');
reset role;

create temp table claimed as select studio_private.comm_claim() as job;
select is((select job->>'channel' from claimed),'email','external delivery acquires a lease');
select ok(not studio_private.comm_result((select (job->>'id')::uuid from claimed),gen_random_uuid(),'accepted'),'invalid lease cannot transition a delivery');
select ok(studio_private.comm_result((select (job->>'id')::uuid from claimed),(select (job->>'lease')::uuid from claimed),'accepted'),'provider acceptance is recorded');
select is((select state from studio_private.communication_deliveries where channel='email'),'accepted','acceptance does not mark the message delivered');
select set_config('test.comm_callback',gen_random_uuid()::text,true);
select ok(studio_private.comm_callback((select (job->>'id')::uuid from claimed),(select (job->>'lease')::uuid from claimed),
  current_setting('test.comm_callback')::uuid,true),'matching callback confirms delivery');
select ok(not studio_private.comm_callback((select (job->>'id')::uuid from claimed),(select (job->>'lease')::uuid from claimed),
  current_setting('test.comm_callback')::uuid,true),'callback replay does not create another transition');

update public.trainer_assignments set ended_at=clock_timestamp() where id=pg_temp.cid(30);
truncate claimed;
insert into claimed select studio_private.comm_claim();
select ok(not studio_private.comm_result((select (job->>'id')::uuid from claimed),(select (job->>'lease')::uuid from claimed),'timeout'),
  'timeout queues a retry');
select is((select state from studio_private.communication_deliveries where id=(select (job->>'id')::uuid from claimed)),'queued','temporary failure retains a queued job');
select ok((select available_at>clock_timestamp() from studio_private.communication_deliveries where id=(select (job->>'id')::uuid from claimed)),
  'backoff is persisted');

set local role authenticated;
select is(pg_temp.c_actor(3),pg_temp.cid(3),'subject can withdraw consent');
select ok(public.communication_preference(pg_temp.cid(10),'email','service',false),'consent withdrawal succeeds');
reset role;
select is((select reason from studio_private.communication_deliveries where id=(select (job->>'id')::uuid from claimed)),
  'consent_withdrawn','withdrawal cancels queued delivery atomically');
select is(studio_private.comm_claim(),null,'cancelled delivery cannot be claimed');

insert into public.class_types(id,gym_id,trainer_id,title,description,duration_minutes,capacity)
  values(pg_temp.cid(40),pg_temp.cid(10),pg_temp.cid(2),'Mobility','',30,8);
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
  values(pg_temp.cid(41),pg_temp.cid(10),pg_temp.cid(40),pg_temp.cid(2),'Coach','Mobility','','America/New_York',
    now()+interval '50 minutes',now()+interval '80 minutes',8);
set local role authenticated;
select is(pg_temp.c_actor(3),pg_temp.cid(3),'member restores explicit consent');
select ok(public.communication_preference(pg_temp.cid(10),'email','service',true),'new service consent is recorded separately');
reset role;
insert into public.class_bookings(id,gym_id,session_id,member_id,request_id) values
  (pg_temp.cid(42),pg_temp.cid(10),pg_temp.cid(41),pg_temp.cid(13),pg_temp.cid(43));
select is((select count(*) from studio_private.communication_events where kind='booking_confirmed'),1::bigint,'booking creates its own transactional inbox event');
select is(studio_private.comm_plan_reminders(),1,'upcoming booking creates the nearest reminder');
select is(studio_private.comm_plan_reminders(),0,'planning retry is idempotent');
update public.class_sessions set starts_at=starts_at+interval '1 day',ends_at=ends_at+interval '1 day',revision=2 where id=pg_temp.cid(41);
select is((select count(*) from studio_private.communication_events where kind='class_rescheduled'),2::bigint,'reschedule informs member and trainer');
select is((select d.state from studio_private.communication_deliveries d join studio_private.communication_events e on d.event_id=e.id
  where e.kind='class_reminder' and d.channel='email'),'cancelled','reschedule cancels the old reminder');
update public.class_sessions set cancelled_at=clock_timestamp(),revision=3 where id=pg_temp.cid(41);
select is((select count(*) from studio_private.communication_events where kind='class_cancelled'),2::bigint,'cancellation informs member and trainer');

update public.gym_members set status='revoked' where (gym_id,user_id)=(pg_temp.cid(10),pg_temp.cid(3));
select ok(not exists(select from studio_private.communication_deliveries where state='queued'),'revocation stops pending jobs');
set local role authenticated;
select is(pg_temp.c_actor(3),pg_temp.cid(3),'revoked identity still has an Auth subject');
select throws_ok($$select public.communication_inbox(pg_temp.cid(10),'member',0)$$,'42501',null,'revoked membership cannot read inbox');
reset role;
update public.gym_members set status='active' where (gym_id,user_id)=(pg_temp.cid(10),pg_temp.cid(3));
select ok(studio_private.comm_enqueue(pg_temp.cid(10),pg_temp.cid(3),'member','trainer_ended',pg_temp.cid(30),'later',pg_temp.cid(13)),
  'new event may be queued after membership is restored');
update public.gyms set status='suspended' where id=pg_temp.cid(10);
select ok(not exists(select from studio_private.communication_deliveries where state='queued'),'suspension cancels pending jobs');
set local role authenticated;
select is(pg_temp.c_actor(1),pg_temp.cid(1),'admin still has an Auth subject');
select throws_ok($$select public.communication_admin(pg_temp.cid(10),0,false)$$,'42501',null,'suspended gym cannot read communication delivery');
reset role;

insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.cid(70),pg_temp.cid(20),'Monthly',1,1000,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.cid(71),pg_temp.cid(20),pg_temp.cid(26),pg_temp.cid(70),
    ((now() at time zone 'UTC')::date+7-interval '1 month')::date,'Monthly',1,1000,'USD',2);
insert into studio_private.communication_channels values(pg_temp.cid(20),'email',true);
set local role authenticated;
select is(pg_temp.c_actor(5),pg_temp.cid(5),'other gym admin active');
select ok(public.communication_save_rules(pg_temp.cid(20),array[5,6,7,8,9]::smallint[],array[60]::smallint[],true,'00:00','00:00'),
  'other gym configures its own reminder rules');
select is(pg_temp.c_actor(6),pg_temp.cid(6),'other gym member active');
select ok(public.communication_preference(pg_temp.cid(20),'email','service',true),'other gym member opts in independently');
reset role;
select is(studio_private.comm_plan_reminders(),1,'planner remembers a membership nearing expiry but skips the unrecognized balance');
select ok(not exists(select from studio_private.communication_events where kind='billing_due'),'no unrecognized billing reminder is created');
insert into public.membership_assignments(id,gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.cid(72),gym_id,member_id,plan_id,id,ends_before,plan_name,duration_months,price_minor,currency,currency_minor_digits
  from public.membership_assignments where id=pg_temp.cid(71);
select is(studio_private.comm_claim()->>'state','skipped','renewal supersedes the pending expiry notification');
select is((select d.state from studio_private.communication_deliveries d join studio_private.communication_events e on d.event_id=e.id
  where e.kind='membership_expiring' and d.channel='email'),'cancelled','superseded expiry notification cannot be sent');
set local role authenticated;
select is(pg_temp.c_actor(5),pg_temp.cid(5),'billing admin active');
select is(public.recognize_billing_obligation(pg_temp.cid(20),pg_temp.cid(71)),'recognized','existing billing flow explicitly recognizes the balance');
reset role;
select is(studio_private.comm_plan_reminders(),1,'recognized outstanding obligation may generate a reminder');
select is((select count(*) from studio_private.communication_events where kind='billing_due'),1::bigint,'one billing reminder is recorded');
insert into studio_private.payment_connections(gym_id,provider,merchant_ref,status)
  values(pg_temp.cid(20),'simulator','communication-lab-merchant','sandbox');
set local role authenticated;
select is(pg_temp.c_actor(6),pg_temp.cid(6),'member is authorized to start checkout');
select set_config('test.communication_checkout',public.start_checkout(pg_temp.cid(20),pg_temp.cid(71),gen_random_uuid())::text,true);
reset role;
select ok(not exists(select from studio_private.communication_events where kind='payment_settled'),'starting checkout creates no financial success notification');
select is(studio_private.apply_payment_event('simulator','communication-lab-merchant',current_setting('test.communication_checkout'),
  'communication-settlement','settled',1000,'USD'),'settled','verified settlement posts through the existing ledger');
select is(studio_private.apply_payment_event('simulator','communication-lab-merchant',current_setting('test.communication_checkout'),
  'communication-settlement','settled',1000,'USD'),'duplicate','provider replay does not create another receipt');
select is((select count(*) from studio_private.communication_events where kind='payment_settled'),1::bigint,'verified settlement produces one notification');
select is(studio_private.apply_payment_event('simulator','communication-lab-merchant',current_setting('test.communication_checkout'),
  'communication-refund','refunded',1000,'USD'),'refunded','verified refund posts a reversal');
select is((select count(*) from studio_private.communication_events where kind='payment_reversed'),1::bigint,'refund notifies the original recipient');

select ok(studio_private.comm_enqueue(pg_temp.cid(20),pg_temp.cid(6),'member','trainer_ended',pg_temp.cid(80),'failure',pg_temp.cid(26)),
  'failure fixture is enqueued');
truncate claimed;
insert into claimed select studio_private.comm_claim();
select ok(not studio_private.comm_result((select (job->>'id')::uuid from claimed),(select (job->>'lease')::uuid from claimed),'permanent'),
  'permanent failure has no delivery acknowledgement');
select is((select state from studio_private.communication_deliveries where id=(select (job->>'id')::uuid from claimed)),
  'failed','permanent failure is terminal');
select set_config('test.communication_failed',(select job->>'id' from claimed),true);
set local role authenticated;
select is(pg_temp.c_actor(5),pg_temp.cid(5),'correct gym admin controls resend');
select ok(public.communication_resend(pg_temp.cid(20),current_setting('test.communication_failed')::uuid),'eligible permanent failure can be resent once');
select ok(not public.communication_resend(pg_temp.cid(20),current_setting('test.communication_failed')::uuid),'a duplicate resend is ignored');
select is(pg_temp.c_actor(1),pg_temp.cid(1),'other admin is still scoped');
select throws_ok($$select public.communication_resend(pg_temp.cid(20),current_setting('test.communication_failed')::uuid)$$,
  '42501',null,'an admin cannot resend across gyms');
reset role;

select * from finish();
rollback;
