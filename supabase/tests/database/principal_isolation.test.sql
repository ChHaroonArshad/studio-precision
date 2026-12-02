begin;
set local search_path = extensions, public, pg_catalog;
select no_plan();

create function pg_temp.principal_id(g int, n int) returns uuid language sql immutable as $$
  select ('46200' || g::text || '00-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.principal_actor(g int, n int) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.principal_id(g,n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.principal_id(g,n),'role','authenticated',
    'is_anonymous',false,'user_metadata',jsonb_build_object('role','gym_admin','platform_admin',true))::text,true);
  return auth.uid();
end
$$;

insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.principal_id(g,n),'principal-'||g||'-'||n||'@example.test',now()
  from generate_series(1,2) g cross join generate_series(1,4) n;
insert into public.gyms(id,name,slug,status)
  select pg_temp.principal_id(g,10),'Principal gym '||g,'principal-gym-'||g,'active' from generate_series(1,2) g;
insert into public.gym_members(gym_id,user_id,role,status)
  select pg_temp.principal_id(g,10),pg_temp.principal_id(g,n),role,'active'
  from generate_series(1,2) g cross join (values (1,'gym_admin'),(2,'trainer'),(3,'member'),(4,'member')) p(n,role);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  select pg_temp.principal_id(g,10),'UTC','USD','[null,null,null,null,null,null,null]'::jsonb from generate_series(1,2) g;
insert into public.members(id,gym_id,user_id,member_number,full_name)
  select pg_temp.principal_id(g,30+n),pg_temp.principal_id(g,10),pg_temp.principal_id(g,n),'M-'||n,'Member '||g||'-'||n
  from generate_series(1,2) g cross join (values (3),(4)) p(n);
insert into public.trainer_assignments(gym_id,member_id,trainer_id)
  select pg_temp.principal_id(g,10),pg_temp.principal_id(g,33),pg_temp.principal_id(g,2) from generate_series(1,2) g;
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.principal_id(g,40),pg_temp.principal_id(g,10),'Monthly '||g,1,4900,'USD',2 from generate_series(1,2) g;
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.principal_id(g,40+n),pg_temp.principal_id(g,10),pg_temp.principal_id(g,30+n),pg_temp.principal_id(g,40),
    (now() at time zone 'UTC')::date-3,'Monthly '||g,1,4900,'USD',2
  from generate_series(1,2) g cross join (values (3),(4)) p(n);
insert into public.workout_templates(id,gym_id,author_id,name,notes)
  select pg_temp.principal_id(g,50),pg_temp.principal_id(g,10),pg_temp.principal_id(g,2),'Strength '||g,''
  from generate_series(1,2) g;
insert into public.workout_assignments(id,gym_id,member_id,template_id,template_revision,request_id,scheduled_on,timezone,title,notes,prescription)
  select pg_temp.principal_id(g,50+n),pg_temp.principal_id(g,10),pg_temp.principal_id(g,30+n),pg_temp.principal_id(g,50),1,
    pg_temp.principal_id(g,150+n),(now() at time zone 'UTC')::date,'UTC','Strength '||g,'',
    '[{"position":1,"sets":1,"target":8,"name":"Box squat","kind":"reps"}]'::jsonb
  from generate_series(1,2) g cross join (values (3),(4)) p(n);
insert into public.class_types(id,gym_id,trainer_id,title,description,duration_minutes,capacity)
  select pg_temp.principal_id(g,60),pg_temp.principal_id(g,10),pg_temp.principal_id(g,2),'Mobility '||g,'',45,4
  from generate_series(1,2) g;
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
  select pg_temp.principal_id(g,61),pg_temp.principal_id(g,10),pg_temp.principal_id(g,60),pg_temp.principal_id(g,2),
    'Coach '||g,'Mobility '||g,'','UTC',now()+interval '1 day',now()+interval '1 day 45 minutes',4
  from generate_series(1,2) g;
insert into public.class_bookings(id,gym_id,session_id,member_id,request_id)
  select pg_temp.principal_id(g,60+n),pg_temp.principal_id(g,10),pg_temp.principal_id(g,61),pg_temp.principal_id(g,30+n),
    pg_temp.principal_id(g,160+n) from generate_series(1,2) g cross join (values (3),(4)) p(n);
insert into studio_private.billing_obligations(gym_id,member_id,term_id,recognized_on,recognized_by,source)
  select pg_temp.principal_id(g,10),pg_temp.principal_id(g,30+n),pg_temp.principal_id(g,40+n),
    (now() at time zone 'UTC')::date,pg_temp.principal_id(g,1),'admin_confirmation'
  from generate_series(1,2) g cross join (values (3),(4)) p(n);
insert into public.payment_entries(id,gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,memo,recorded_by,recorded_on,timezone)
  select pg_temp.principal_id(g,70+n),pg_temp.principal_id(g,10),pg_temp.principal_id(g,30+n),pg_temp.principal_id(g,40+n),
    pg_temp.principal_id(g,170+n),n,1000,'cash','Staff-only note',pg_temp.principal_id(g,1),(now() at time zone 'UTC')::date,'UTC'
  from generate_series(1,2) g cross join (values (3),(4)) p(n);

set local role authenticated;
select is(pg_temp.principal_actor(1,1),pg_temp.principal_id(1,1),'Gym A Admin is authenticated as the intended subject');
select is((select count(id) from public.members),2::bigint,'Gym A Admin sees only their two seeded members');
select is(public.payment_receipt(pg_temp.principal_id(1,10),pg_temp.principal_id(1,73))->>'memo','Staff-only note','Gym A Admin can review their tenant receipt');
select throws_ok($$select public.payment_receipt(pg_temp.principal_id(2,10),pg_temp.principal_id(2,73))$$,'42501',null,'Gym A Admin cannot read a seeded Gym B receipt');
select throws_ok($$select public.recognize_billing_obligation(pg_temp.principal_id(2,10),pg_temp.principal_id(2,43))$$,'42501',null,'Gym A Admin cannot mutate a seeded Gym B term');
select is(public.platform_access()->>'kind','denied','Editable metadata grants no platform capabilities');

select is(pg_temp.principal_actor(1,2),pg_temp.principal_id(1,2),'Gym A Trainer is the intended subject');
select is((select count(id) from public.workout_assignments),1::bigint,'Trainer sees only the currently assigned member workout');
select is(jsonb_array_length(public.class_roster(pg_temp.principal_id(1,10),pg_temp.principal_id(1,61))->'bookings'),2,'Trainer can see their own class roster');
select throws_ok($$select public.class_roster(pg_temp.principal_id(2,10),pg_temp.principal_id(2,61))$$,'42501',null,'Trainer cannot see the other populated roster');
select throws_ok($$select public.gym_report(pg_temp.principal_id(1,10))$$,'42501',null,'Trainer lacks the Admin report permission');

select is(pg_temp.principal_actor(1,3),pg_temp.principal_id(1,3),'Gym A Member is the intended subject');
select is((select count(id) from public.membership_assignments),1::bigint,'Member sees their own term only');
select is((select count(id) from public.workout_assignments),1::bigint,'Member sees their own workout only');
select is(public.payment_receipt(pg_temp.principal_id(1,10),pg_temp.principal_id(1,73))->>'memo',null,'Member receipt hides the staff-only memo');
select throws_ok($$select public.payment_receipt(pg_temp.principal_id(1,10),pg_temp.principal_id(1,74))$$,'42501',null,'Member cannot read a peer receipt in their own gym');
select throws_ok($$select public.class_roster(pg_temp.principal_id(1,10),pg_temp.principal_id(1,61))$$,'42501',null,'Member cannot access the Trainer roster');
select throws_ok($$select public.class_board(pg_temp.principal_id(2,10),'upcoming',0)$$,'42501',null,'Member cannot browse the other populated gym');

select is(pg_temp.principal_actor(2,3),pg_temp.principal_id(2,3),'Gym B Member is a separate subject');
select is((select count(id) from public.membership_assignments where id=pg_temp.principal_id(2,43)),1::bigint,'Gym B Member can read their seeded term');
select is((select count(id) from public.workout_assignments where id=pg_temp.principal_id(1,53)),0::bigint,'Gym B Member cannot read Gym A workout');
reset role;
select * from finish();
rollback;
