begin;
create function pg_temp.lifecycle_id(n int) returns uuid language sql immutable
  as $$ select ('71580000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.lifecycle_actor(n int,method text default 'password') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.lifecycle_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.lifecycle_id(n),'role','authenticated',
      'is_anonymous',false,'amr',jsonb_build_array(jsonb_build_object('method',method)))::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.lifecycle_id(n),'lifecycle-'||n||'@example.test',now() from generate_series(1,4) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.lifecycle_id(11),'Lifecycle fixture','lifecycle-fixture','active'),
  (pg_temp.lifecycle_id(12),'Other lifecycle gym','lifecycle-foreign-fixture','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(1),'gym_admin','active'),
  (pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(2),'member','active'),
  (pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(3),'trainer','active'),
  (pg_temp.lifecycle_id(12),pg_temp.lifecycle_id(4),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours,attendance_visits_enabled,attendance_grace_days)
  values(pg_temp.lifecycle_id(11),'UTC','USD','[null,null,null,null,null,null,null]',true,7);
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.lifecycle_id(21),pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(2),'LIFE-21','Lifecycle member'),
  (pg_temp.lifecycle_id(22),pg_temp.lifecycle_id(11),null,'LIFE-22','Expired test term'),
  (pg_temp.lifecycle_id(23),pg_temp.lifecycle_id(11),null,'LIFE-23','Existing overnight visit');
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits,benefits)
  values(pg_temp.lifecycle_id(31),pg_temp.lifecycle_id(11),'Lifecycle fixture plan',1,1000,'USD',2,array['Purchase benefit']);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits,purchased_benefits)
select pg_temp.lifecycle_id(t),pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(m),pg_temp.lifecycle_id(31),
  (now() at time zone 'UTC')::date-offset_days,'Snapshot',1,1000,'USD',2,array['Purchase benefit']
  from (values (41,21,7),(42,22,70),(43,23,10)) fixture(t,m,offset_days);
insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id)
  values(pg_temp.lifecycle_id(51),pg_temp.lifecycle_id(11),'Lifecycle booking','','30',5,pg_temp.lifecycle_id(3));
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
select pg_temp.lifecycle_id(51+n),pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(51),pg_temp.lifecycle_id(3),
  'Fixture trainer','Lifecycle class','','UTC',now()+make_interval(days=>n),now()+make_interval(days=>n,mins=>30),5
  from generate_series(1,3)n;
insert into public.attendance(gym_id,member_id,timezone,checked_in_at,session_tracked)
  values(pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(23),'UTC',now()-interval '1 day',true);

set local role authenticated;
select pg_temp.lifecycle_actor(2);
do $$ begin
  if public.change_class_booking(pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(52),1,pg_temp.lifecycle_id(61),null) is distinct from 'booked'
    then raise exception 'Bookable class did not accept the eligible member'; end if;
end $$;
select pg_temp.lifecycle_actor(1);
do $suspend$
declare g uuid:=pg_temp.lifecycle_id(11); t uuid:=pg_temp.lifecycle_id(41); m uuid:=pg_temp.lifecycle_id(21);
  today date:=(now() at time zone 'UTC')::date; original_time timestamptz; original_day date; result jsonb;
begin
  if public.recognize_billing_obligation(g,t) is distinct from 'recognized' then raise exception 'Fixture debt not recognized'; end if;
  if public.transition_membership(g,t,0,'suspend','',true) is distinct from 'invalid'
    or public.transition_membership(g,t,0,'suspend','Requested by member',false) is distinct from 'invalid'
    or public.transition_membership(g,t,0,'suspend','Requested by member',true) is distinct from 'saved'
    or public.transition_membership(g,t,0,'resume','Stale request',true) is distinct from 'stale'
    or public.transition_membership(g,t,1,'suspend','Duplicate',true) is distinct from 'invalid_transition'
    or public.transition_membership(g,pg_temp.lifecycle_id(42),0,'resume','Expired',true) is distinct from 'invalid_transition'
    then raise exception 'Transition validation or revision check failed'; end if;
  if public.record_attendance(g,m,today) is distinct from 'membership_ineligible'
    or public.attendance_eligible_candidates(g,array[m]) is distinct from '{}'::uuid[]
    then raise exception 'Grace let a suspended member check in'; end if;
  if public.transition_membership(g,pg_temp.lifecycle_id(43),0,'suspend','Keep existing checkout',true) is distinct from 'saved'
    then raise exception 'Overnight test suspension failed'; end if;
  select checked_in_at,attendance_date into strict original_time,original_day from public.attendance where member_id=pg_temp.lifecycle_id(23);
  if public.close_attendance_visit(g,pg_temp.lifecycle_id(23),original_day,original_time) is distinct from 'closed'
    then raise exception 'Suspension blocked checkout'; end if;
  result:=public.admin_membership_register(g,'{"status":"suspended"}',1);
  if jsonb_array_length(result->'rows')<>2 then raise exception 'Register did not show the suspended terms'; end if;
end $suspend$;
do $snapshot$
declare g uuid:=pg_temp.lifecycle_id(11); today date:=(now() at time zone 'UTC')::date; result jsonb;
begin
  result:=public.gym_report(g,today,today);
  if result->'membership'->>'suspended' is distinct from '2' or result->'membership'->>'active' is distinct from '0'
    or public.admin_member_overview(g)->>'active_memberships' is distinct from '0'
    then raise exception 'Current snapshot and reporting disagree'; end if;
end $snapshot$;
select pg_temp.lifecycle_actor(2);
do $$ begin
  if public.change_class_booking(pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(53),1,pg_temp.lifecycle_id(62),null) is distinct from 'not_eligible'
    then raise exception 'A suspended member booked a new class'; end if;
  if (select count(id) from public.membership_assignments where access_state='suspended')<>1
    then raise exception 'Member lifecycle read is not self-only'; end if;
end $$;
select pg_temp.lifecycle_actor(1);
do $cancel$
declare g uuid:=pg_temp.lifecycle_id(11); t uuid:=pg_temp.lifecycle_id(41); m uuid:=pg_temp.lifecycle_id(21);
  today date:=(now() at time zone 'UTC')::date; ending date; renewal uuid;
begin
  if public.transition_membership(g,t,1,'resume','Resume access',true) is distinct from 'saved'
    then raise exception 'Resumption failed'; end if;
  if public.attendance_eligible_candidates(g,array[m]) is distinct from array[m]
    then raise exception 'Resumption did not restore attendance eligibility'; end if;
  if public.transition_membership(g,t,2,'cancel','End access',true) is distinct from 'saved'
    or public.transition_membership(g,t,3,'cancel','Duplicate',true) is distinct from 'invalid_transition'
    or public.transition_membership(g,t,3,'resume','Terminal term',true) is distinct from 'invalid_transition'
    or public.record_attendance(g,m,today) is distinct from 'membership_ineligible'
    then raise exception 'Resume, cancellation or terminal protection failed'; end if;
  if public.membership_term_balance(g,t)->>'outstanding_minor' is distinct from '1000'
    then raise exception 'Cancellation changed the financial obligation'; end if;
  select ends_before into strict ending from public.membership_assignments where id=t;
  renewal:=public.append_membership_assignment(g,m,pg_temp.lifecycle_id(31),ending,t);
  if not exists(select from public.membership_assignments where id=renewal and previous_id=t and access_state='available')
    or not exists(select from public.membership_assignments where id=t and access_state='cancelled' and ends_before=ending)
    then raise exception 'Renewal changed purchased cancellation history'; end if;
  if jsonb_array_length(public.read_membership_access_events(g,t,1))<>3
    then raise exception 'Lifecycle events were not retained'; end if;
end $cancel$;
do $$ declare g uuid:=pg_temp.lifecycle_id(11); today date:=(now() at time zone 'UTC')::date; begin
  if public.gym_report(g,today,today)->'membership'->>'cancellations' is distinct from '1'
    or public.gym_report(g,today-1,today-1)->'membership'->>'cancelled' is distinct from '0'
    then raise exception 'Cancellation event or historical cutoff was wrong'; end if;
end $$;
select pg_temp.lifecycle_actor(2);
do $$ begin
  if public.change_class_booking(pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(54),1,pg_temp.lifecycle_id(63),null) is distinct from 'not_eligible'
    then raise exception 'A cancelled term still granted class access'; end if;
end $$;
do $$ declare n int; begin
  foreach n in array array[2,3,4,1] loop
    perform pg_temp.lifecycle_actor(n,case when n=1 then 'recovery' else 'password' end);
    begin
      perform public.transition_membership(pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(41),3,'resume','Forbidden',true);
      raise exception 'Unauthorized lifecycle action';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.read_membership_access_events(pg_temp.lifecycle_id(11),pg_temp.lifecycle_id(41),1);
      raise exception 'Unauthorized lifecycle audit read';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;
do $$ begin
  if not exists(select from public.class_bookings where gym_id=pg_temp.lifecycle_id(11)
    and request_id=pg_temp.lifecycle_id(61) and cancelled_at is null)
    or (select count(*) from public.class_bookings where gym_id=pg_temp.lifecycle_id(11))<>1
    or not exists(select from public.membership_assignments where id=pg_temp.lifecycle_id(41)
      and price_minor=1000 and currency='USD' and purchased_benefits=array['Purchase benefit'] and plan_name='Snapshot')
    or has_column_privilege('authenticated','public.membership_assignments','access_state','UPDATE')
    or has_table_privilege('authenticated','studio_private.membership_access_events','DELETE')
    or has_function_privilege('anon','public.transition_membership(uuid,uuid,integer,text,text,boolean)','EXECUTE')
    then raise exception 'Existing booking, purchase or privileges changed unexpectedly'; end if;
end $$;
rollback;
