begin;

create function pg_temp.visit_id(n integer) returns uuid language sql immutable
  as $$ select ('68310000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.visit_actor(n integer, anonymous boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.visit_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.visit_id(n),'role','authenticated',
      'is_anonymous',anonymous,'amr',jsonb_build_array(jsonb_build_object('method','password')))::text,true);
end $$;

insert into auth.users(id,email,email_confirmed_at)
select pg_temp.visit_id(n),'visit-'||n||'@example.test',now() from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.visit_id(11),'Visit fixture','visit-lifecycle-fixture','active'),
  (pg_temp.visit_id(12),'Foreign fixture','visit-foreign-fixture','active'),
  (pg_temp.visit_id(13),'Suspended fixture','visit-suspended-fixture','suspended');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.visit_id(11),pg_temp.visit_id(1),'gym_admin','active'),
  (pg_temp.visit_id(11),pg_temp.visit_id(2),'member','active'),
  (pg_temp.visit_id(11),pg_temp.visit_id(3),'trainer','active'),
  (pg_temp.visit_id(11),pg_temp.visit_id(4),'gym_admin','revoked'),
  (pg_temp.visit_id(12),pg_temp.visit_id(5),'gym_admin','active'),
  (pg_temp.visit_id(13),pg_temp.visit_id(6),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours,attendance_visits_enabled) values
  (pg_temp.visit_id(11),'Pacific/Kiritimati','USD','[null,null,null,null,null,null,null]',true),
  (pg_temp.visit_id(12),'Pacific/Honolulu','USD','[null,null,null,null,null,null,null]',false);
insert into public.members(id,gym_id,user_id,member_number,full_name,status) values
  (pg_temp.visit_id(21),pg_temp.visit_id(11),pg_temp.visit_id(2),'A-21','Own visit','active'),
  (pg_temp.visit_id(22),pg_temp.visit_id(11),null,'A-22','No eligibility','active'),
  (pg_temp.visit_id(23),pg_temp.visit_id(11),null,'A-23','Archived record','archived'),
  (pg_temp.visit_id(24),pg_temp.visit_id(12),null,'B-24','Foreign record','active'),
  (pg_temp.visit_id(25),pg_temp.visit_id(11),null,'A-25','Overnight visit','active');
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.visit_id(31),pg_temp.visit_id(11),'Visit fixture plan',1,1200,'USD',2);
insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select pg_temp.visit_id(11),pg_temp.visit_id(n),pg_temp.visit_id(31),starts_on,'Visit fixture plan',1,1200,'USD',2
from (values
  (21,(clock_timestamp() at time zone 'Pacific/Kiritimati')::date),
  (22,((clock_timestamp() at time zone 'Pacific/Kiritimati')::date - interval '1 month')::date),
  (25,(clock_timestamp() at time zone 'Pacific/Kiritimati')::date-80)
) as fixture(n,starts_on);
insert into public.attendance(gym_id,member_id,timezone,checked_in_at,session_tracked)
  values(pg_temp.visit_id(11),pg_temp.visit_id(25),'Pacific/Kiritimati',clock_timestamp()-interval '2 days',true);

set local role authenticated;
select pg_temp.visit_actor(1);
do $staff$
declare gym uuid:=pg_temp.visit_id(11); customer uuid:=pg_temp.visit_id(21);
  today date:=(clock_timestamp() at time zone 'Pacific/Kiritimati')::date;
  started timestamptz; finished timestamptz; revised timestamptz;
begin
  if public.record_attendance(gym,customer,today-1) is distinct from 'date_changed'
    or public.record_attendance(gym,pg_temp.visit_id(22),today) is distinct from 'membership_ineligible'
    or public.record_attendance(gym,pg_temp.visit_id(23),today) is distinct from 'not_eligible'
    or public.record_attendance(gym,pg_temp.visit_id(24),today) is distinct from 'not_eligible'
    or public.record_attendance(gym,pg_temp.visit_id(25),today) is distinct from 'previous_visit_open'
    then raise exception 'Eligibility, boundary, archival or tenant mismatch'; end if;
  if public.record_attendance(gym,customer,today) is distinct from 'recorded'
    or public.record_attendance(gym,customer,today) is distinct from 'already_checked_in'
    then raise exception 'Eligible check-in was not single-entry'; end if;
  select checked_in_at into strict started from public.attendance where member_id=customer;
  if jsonb_array_length(public.open_attendance_visits(gym)->'rows')<>2
    then raise exception 'Queue did not contain two open visits'; end if;
  if public.close_attendance_visit(gym,customer,today,started-interval '1 second') is distinct from 'stale'
    or public.close_attendance_visit(gym,customer,today,started) is distinct from 'closed'
    or public.close_attendance_visit(gym,customer,today,started) is distinct from 'stale'
    then raise exception 'Checkout conflict or replay was accepted'; end if;
  select checked_out_at into strict finished from public.attendance where member_id=customer;
  revised:=finished-interval '1 microsecond';
  if finished is null or finished<started then raise exception 'Invalid recorded checkout'; end if;
  if public.correct_attendance_visit(gym,customer,today,started,finished,started,null,'Reopen') is distinct from 'invalid'
    or public.correct_attendance_visit(gym,customer,today,started,finished,started-interval '24 hours',finished,'Wrong day') is distinct from 'invalid'
    or public.correct_attendance_visit(gym,customer,today,started,finished,started,finished,'  ') is distinct from 'invalid'
    or public.correct_attendance_visit(gym,customer,today,started,null,started,finished,'Stale') is distinct from 'stale'
    or public.correct_attendance_visit(gym,customer,today,started,finished,started,revised,'Adjust checkout') is distinct from 'corrected'
    then raise exception 'Invalid, stale or valid correction handled incorrectly'; end if;
  select attendance_date,checked_in_at into strict today,started from public.attendance where member_id=pg_temp.visit_id(25);
  if public.close_attendance_visit(gym,pg_temp.visit_id(25),today,started) is distinct from 'closed'
    then raise exception 'Overnight checkout failed after expiry'; end if;
  begin
    update public.attendance set checked_in_at=now() where gym_id=gym;
    raise exception 'Ordinary update changed an attendance timestamp';
  exception when insufficient_privilege then null;
  end;
  begin
    perform reason from studio_private.attendance_corrections;
    raise exception 'Ordinary read disclosed correction evidence';
  exception when insufficient_privilege then null;
  end;
end
$staff$;

select pg_temp.visit_actor(2);
do $$ begin
  if (select count(*) from public.attendance where gym_id=pg_temp.visit_id(11))<>1
    or not exists(select 1 from public.attendance where member_id=pg_temp.visit_id(21) and checked_out_at is not null)
    then raise exception 'Member self-read did not isolate visits'; end if;
end $$;
do $denials$
declare n integer; g uuid;
begin
  foreach n in array array[2,3,4,5,6,7,1] loop
    perform pg_temp.visit_actor(n,n=1);
    g:=pg_temp.visit_id(case when n=6 then 13 else 11 end);
    begin
      perform public.open_attendance_visits(g);
      raise exception 'Unauthorized queue read for actor %',n;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.close_attendance_visit(g,pg_temp.visit_id(21),current_date,now());
      raise exception 'Unauthorized checkout for actor %',n;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.correct_attendance_visit(g,pg_temp.visit_id(21),current_date,now(),null,now(),null,'Rejected');
      raise exception 'Unauthorized correction for actor %',n;
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$denials$;
reset role;

do $evidence$
declare before_day date; before_zone text;
begin
  select attendance_date,timezone into strict before_day,before_zone from public.attendance where member_id=pg_temp.visit_id(21);
  update public.gym_settings set timezone='Pacific/Honolulu',attendance_grace_days=7 where gym_id=pg_temp.visit_id(11);
  if not exists(select 1 from public.attendance where member_id=pg_temp.visit_id(21) and attendance_date=before_day and timezone=before_zone)
    or (select count(*) from studio_private.attendance_corrections where member_id=pg_temp.visit_id(21)
      and actor_id=pg_temp.visit_id(1) and previous_in=revised_in and previous_out>revised_out and reason='Adjust checkout')<>1
    or has_schema_privilege('studio_attendance_writer','studio_private','CREATE')
    or has_function_privilege('anon','public.open_attendance_visits(uuid)','EXECUTE')
    or has_function_privilege('service_role','public.close_attendance_visit(uuid,uuid,date,timestamptz)','EXECUTE')
    then raise exception 'Stored timezone, correction audit or ACL was incorrect'; end if;
end
$evidence$;
set local role authenticated;
select pg_temp.visit_actor(1);
do $$ begin
  if public.record_attendance(pg_temp.visit_id(11),pg_temp.visit_id(22),(clock_timestamp() at time zone 'Pacific/Honolulu')::date)
    is distinct from 'recorded' then raise exception 'Configured grace period was rejected'; end if;
end $$;
select pg_temp.visit_actor(5);
do $$ begin
  if public.record_attendance(pg_temp.visit_id(12),pg_temp.visit_id(24),(statement_timestamp() at time zone 'Pacific/Honolulu')::date)
    is distinct from 'recorded' then raise exception 'Legacy fallback stopped admitting active customers'; end if;
  if not exists(select 1 from public.attendance where member_id=pg_temp.visit_id(24) and not session_tracked and checked_out_at is null)
    then raise exception 'Legacy fallback invented a visit duration'; end if;
end $$;
rollback;
