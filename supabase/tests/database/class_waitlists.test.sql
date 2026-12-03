begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();
grant studio_class_waitlist_worker to current_user with inherit false,set true;
create function pg_temp.wl_id(n integer) returns uuid language sql immutable as $$
  select ('34700000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.wl_actor(n integer, recovery boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.wl_id(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.wl_id(n),'role','authenticated',
    'amr',case when recovery then '["recovery"]'::jsonb else '["password"]'::jsonb end)::text,true);
  return auth.uid();
end $$;
create function pg_temp.wl_summary(session integer default 101,gym integer default 10,roster boolean default false)
returns jsonb language sql as $$
  select public.class_waitlist_board(pg_temp.wl_id(gym),array[pg_temp.wl_id(session)],roster)->pg_temp.wl_id(session)::text
$$;
create function pg_temp.wl_action(req integer,kind text,entry text default null,session integer default 101,gym integer default 10)
returns text language sql as $$
  select public.class_waitlist_action(pg_temp.wl_id(gym),pg_temp.wl_id(session),1,
    case when entry is not null then current_setting('test.wl_'||entry)::uuid end,pg_temp.wl_id(req),kind)
$$;
create function pg_temp.wl_book(req integer,session integer default 101, cancel text default null) returns text language sql as $$
  select public.change_class_booking(pg_temp.wl_id(10),pg_temp.wl_id(session),1,pg_temp.wl_id(req),
    case when cancel is not null then current_setting('test.wl_'||cancel)::uuid end)
$$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.wl_id(n),'waitlist-qa-'||n||'@example.test',now() from generate_series(1,9) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.wl_id(10),'Waitlist synthetic A','waitlist-qa-a','active'),(pg_temp.wl_id(20),'Waitlist synthetic B','waitlist-qa-b','active');
insert into public.gym_members(gym_id,user_id,role,status) select pg_temp.wl_id(g),pg_temp.wl_id(u),r,'active' from (values
  (10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(10,5,'member'),(10,6,'member'),(10,7,'member'),
  (20,8,'member'),(20,9,'trainer')
) f(g,u,r);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.wl_id(10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]'),
  (pg_temp.wl_id(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name)
select pg_temp.wl_id(m),pg_temp.wl_id(g),pg_temp.wl_id(u),'WL-'||m,'Waitlist Member '||m from (values
  (13,10,3),(14,10,4),(15,10,5),(16,10,6),(17,10,7),(28,20,8)
) f(m,g,u);
insert into public.membership_plans(gym_id,id,name,duration_months,price_minor,currency,currency_minor_digits)
values(pg_temp.wl_id(10),pg_temp.wl_id(30),'Synthetic monthly plan',1,100,'PKR',2);
insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select pg_temp.wl_id(10),pg_temp.wl_id(n),pg_temp.wl_id(30),(now() at time zone 'Asia/Karachi')::date,
  'Synthetic monthly plan',1,100,'PKR',2 from generate_series(13,16) n;
insert into public.class_types(id,gym_id,trainer_id,title,description,duration_minutes,capacity)
values(pg_temp.wl_id(31),pg_temp.wl_id(10),pg_temp.wl_id(2),'Synthetic studio class','',30,1),
      (pg_temp.wl_id(32),pg_temp.wl_id(20),pg_temp.wl_id(9),'Foreign studio class','',30,1);
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
select pg_temp.wl_id(s),pg_temp.wl_id(g),pg_temp.wl_id(t),pg_temp.wl_id(u),'Synthetic instructor','Small class','',z,
  now()+h*interval '1 hour',now()+h*interval '1 hour'+interval '30 minutes',1
from (values(101,10,31,2,'Asia/Karachi',12),(102,10,31,2,'Asia/Karachi',15),(201,20,32,9,'UTC',12)) f(s,g,t,u,z,h);

select ok(not has_table_privilege('authenticated','studio_private.class_waitlist','select'),'waitlist table is private');
select ok(not has_function_privilege('authenticated','studio_private.waitlist_tick(integer)','execute'),'workers are not ordinary API callers');
select ok(not has_function_privilege('anon','public.class_waitlist_board(uuid,uuid[],boolean)','execute'),'signed-out callers cannot observe the queue');
set local role authenticated;
select is(pg_temp.wl_actor(3),pg_temp.wl_id(3),'first member identity is verified');
select is(pg_temp.wl_action(300,'join'),'seat_available','waitlist is only for a full session');
select is(pg_temp.wl_book(301),'booked','ordinary booking still works when a seat is open');
select set_config('test.wl_booking',public.class_board(pg_temp.wl_id(10),'upcoming',0)#>>'{sessions,0,own_booking,id}',true);
select is(pg_temp.wl_action(302,'join'),'already_booked','booked member cannot join a waitlist');
select is(pg_temp.wl_actor(4),pg_temp.wl_id(4),'second member is verified');
select is(pg_temp.wl_action(303,'join'),'waiting','second member joins a full session');
select is(pg_temp.wl_action(303,'join'),'waiting','join replay is idempotent');
select is(pg_temp.wl_summary()#>>'{mine,position}','1','first join gets queue position one');
select set_config('test.wl_first',pg_temp.wl_summary()#>>'{mine,id}',true);
select is(pg_temp.wl_actor(5),pg_temp.wl_id(5),'third member is verified');
select is(pg_temp.wl_action(304,'join'),'waiting','third member joins behind second member');
select is(pg_temp.wl_summary()#>>'{mine,position}','2','second join gets queue position two');
select set_config('test.wl_next',pg_temp.wl_summary()#>>'{mine,id}',true);
select is(pg_temp.wl_action(305,'accept','first'),'stale','another member cannot act on the first entry');
select is(pg_temp.wl_actor(7),pg_temp.wl_id(7),'ineligible member identity is verified');
select is(pg_temp.wl_action(306,'join'),'not_eligible','one active term must include the local class date');
select is(pg_temp.wl_actor(3),pg_temp.wl_id(3),'booked member returns');
select is(pg_temp.wl_book(307,101,'booking'),'booking_cancelled','member cancels through the normal booking workflow');
select is(pg_temp.wl_actor(4),pg_temp.wl_id(4),'first waitlisted member returns');
select is(pg_temp.wl_summary()#>>'{mine,state}','offered','the first queued member gets the open seat');
select is(pg_temp.wl_book(308),'waitlist_offer','ordinary booking cannot circumvent a live offer');
select is(pg_temp.wl_actor(6),pg_temp.wl_id(6),'eligible outsider is verified');
select is(pg_temp.wl_book(309),'full','an offered seat is included in the capacity check');
select is(pg_temp.wl_action(310,'join',null,201),'closed','foreign session cannot be selected from the first gym');
select is(pg_temp.wl_summary()#>>'{mine,id}',null,'the ordinary caller never sees another entry identifier');
reset role;

select is((select count(*) from studio_private.communication_events where kind='class_waitlist_offer'),1::bigint,'offer creates one durable inbox event');
select is((select recipient from studio_private.communication_events where kind='class_waitlist_offer'),pg_temp.wl_id(4),'inbox event goes to the first eligible member');
select is((select count(*) from studio_private.communication_deliveries d join studio_private.communication_events e on (d.gym_id,d.event_id)=(e.gym_id,e.id)
  where e.kind='class_waitlist_offer' and d.channel<>'in_app'),0::bigint,'seat offers send no external communication');
update studio_private.class_waitlist set offered_at=clock_timestamp()-interval '16 minutes',deadline=clock_timestamp()-interval '1 minute'
  where id=current_setting('test.wl_first')::uuid;
set local role studio_class_waitlist_worker;
select set_config('test.wl_worker_result',studio_private.waitlist_tick(10)::text,true);
select set_config('test.wl_worker_retry',studio_private.waitlist_tick(10)::text,true);
reset role;
select is(current_setting('test.wl_worker_result'),'1','expiry worker advances one seat');
select is(current_setting('test.wl_worker_retry'),'0','worker retry does not create another offer');
set local role authenticated;
select is(pg_temp.wl_actor(4),pg_temp.wl_id(4),'expired recipient returns');
select is(pg_temp.wl_action(311,'accept','first'),'expired','former recipient cannot accept a timed-out offer');
select is(pg_temp.wl_actor(5),pg_temp.wl_id(5),'next recipient returns');
select is(pg_temp.wl_summary()#>>'{mine,state}','offered','expiry advances to the next eligible member');
select is(pg_temp.wl_action(312,'accept','next'),'booked','next recipient can accept their own offer');
select is(pg_temp.wl_action(312,'accept','next'),'booked','repeated acceptance creates no extra reservation');
select is(pg_temp.wl_actor(1),pg_temp.wl_id(1),'gym Admin identity is verified');
select is(jsonb_array_length(pg_temp.wl_summary(101,10,true)->'roster'),2,'Gym Admin can review queue history');
select is(pg_temp.wl_actor(2),pg_temp.wl_id(2),'session trainer identity is verified');
select is(jsonb_array_length(pg_temp.wl_summary(101,10,true)->'roster'),0,'trainer receives queue counts without private identities');
select throws_ok($$select pg_temp.wl_action(313,'join')$$,'42501',null,'trainer cannot join as a member');
select is(pg_temp.wl_actor(8),pg_temp.wl_id(8),'foreign member identity is verified');
select throws_ok($$select pg_temp.wl_summary()$$,'42501',null,'foreign user cannot query another gym waitlist');
select is(pg_temp.wl_actor(5,true),pg_temp.wl_id(5),'recovery session still has a subject');
select throws_ok($$select pg_temp.wl_summary()$$,'42501',null,'recovery session cannot read the queue');
reset role;

select is((select count(*) from public.class_bookings where session_id=pg_temp.wl_id(101) and cancelled_at is null),
  1::bigint,'exactly one active booking remains after the complete flow');
select is((select count(*) from studio_private.class_waitlist where session_id=pg_temp.wl_id(101) and state in ('waiting','offered')),
  0::bigint,'booked and expired entries remain in terminal history');

set local role authenticated;
select is(pg_temp.wl_actor(3),pg_temp.wl_id(3),'second class incumbent is verified');
select is(pg_temp.wl_book(320,102),'booked','second class can be booked independently');
select set_config('test.wl_booking2',(select s#>>'{own_booking,id}' from jsonb_array_elements(public.class_board(pg_temp.wl_id(10),'upcoming',0)->'sessions') s
  where s->>'id'=pg_temp.wl_id(102)::text),true);
select is(pg_temp.wl_actor(4),pg_temp.wl_id(4),'second class first waiter is verified');
select is(pg_temp.wl_action(321,'join',null,102),'waiting','member can join a different session');
select is(pg_temp.wl_actor(5),pg_temp.wl_id(5),'second class successor is verified');
select is(pg_temp.wl_action(322,'join',null,102),'waiting','next eligible member waits behind the first');
select is(pg_temp.wl_actor(3),pg_temp.wl_id(3),'second class incumbent returns');
select is(pg_temp.wl_book(323,102,'booking2'),'booking_cancelled','cancellation opens one seat');
reset role;
update public.gym_members set status='revoked' where (gym_id,user_id)=(pg_temp.wl_id(10),pg_temp.wl_id(4));
select is((select state from studio_private.class_waitlist where (gym_id,session_id,member_id)=(pg_temp.wl_id(10),pg_temp.wl_id(102),pg_temp.wl_id(14))),
  'ineligible','revocation terminates the former holder immediately');
select is((select state from studio_private.class_waitlist where (gym_id,session_id,member_id)=(pg_temp.wl_id(10),pg_temp.wl_id(102),pg_temp.wl_id(15))),
  'offered','revoked offer automatically advances to another eligible member');
update public.gym_members set status='active' where (gym_id,user_id)=(pg_temp.wl_id(10),pg_temp.wl_id(4));
set local role authenticated;
select is(pg_temp.wl_actor(4),pg_temp.wl_id(4),'restored role is verified');
select is(pg_temp.wl_summary(102)#>>'{mine,state}','ineligible','restoring access does not revive the old waitlist place');
select is(pg_temp.wl_actor(5),pg_temp.wl_id(5),'successor is verified before unlink');
select is(pg_temp.wl_summary(102)#>>'{mine,state}','offered','successor can see their own live offer');
reset role;
update public.members set user_id=null where (gym_id,id)=(pg_temp.wl_id(10),pg_temp.wl_id(15));
select is((select state from studio_private.class_waitlist where (gym_id,session_id,member_id)=(pg_temp.wl_id(10),pg_temp.wl_id(102),pg_temp.wl_id(15))),
  'ineligible','unlinking immediately releases an offer');
select is((select count(*) from studio_private.class_waitlist where session_id=pg_temp.wl_id(102) and state='offered'),
  0::bigint,'no invalid offer consumes capacity');

set local role authenticated;
select is(pg_temp.wl_actor(6),pg_temp.wl_id(6),'third eligible member is verified');
select is(pg_temp.wl_book(324,102),'booked','new booking is possible after the invalid hold is released');
select is(pg_temp.wl_actor(4),pg_temp.wl_id(4),'eligible restored member can take explicit action');
select is(pg_temp.wl_action(325,'join',null,102),'waiting','restored member explicitly joins with a new entry');
reset role;
update public.class_sessions set revision=revision+1,cancelled_at=clock_timestamp() where id=pg_temp.wl_id(102);
select is((select state from studio_private.class_waitlist where request_id=pg_temp.wl_id(325)),'class_changed',
  'cancelling a session closes its active queue without deleting history');
select finish();
rollback;
