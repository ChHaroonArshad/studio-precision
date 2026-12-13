begin;
create function pg_temp.move_id(n int) returns uuid language sql immutable
as $$ select ('52010000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.move_actor(n int, anonymous boolean default false) returns void language sql as $$
  select set_config('request.jwt.claim.sub',pg_temp.move_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.move_id(n),'role','authenticated','is_anonymous',anonymous)::text,true)
$$;
create function pg_temp.move_day() returns date language sql stable as $$ select (now() at time zone 'UTC')::date+5 $$;

insert into auth.users(id,email,email_confirmed_at) select pg_temp.move_id(n),'reschedule-'||n||'@example.test',now() from generate_series(1,5)n;
insert into public.gyms(id,name,slug,status) values
 (pg_temp.move_id(11),'Reschedule fixture','reschedule-fixture','active'), (pg_temp.move_id(12),'Other fixture','reschedule-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
 (pg_temp.move_id(11),pg_temp.move_id(1),'gym_admin','active'), (pg_temp.move_id(11),pg_temp.move_id(2),'trainer','active'),
 (pg_temp.move_id(11),pg_temp.move_id(3),'trainer','active'), (pg_temp.move_id(11),pg_temp.move_id(4),'member','active'),
 (pg_temp.move_id(12),pg_temp.move_id(5),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
 values(pg_temp.move_id(11),'UTC','USD','[["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"],["08:00","18:00"]]');
insert into public.members(id,gym_id,user_id,member_number,full_name)
 values(pg_temp.move_id(40),pg_temp.move_id(11),pg_temp.move_id(4),'S-1','Synthetic booking member');
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
 values(pg_temp.move_id(41),pg_temp.move_id(11),'Test month',1,2000,'USD',2);

set local role authenticated;
select pg_temp.move_actor(1);
do $$ begin
  perform public.append_membership_assignment(pg_temp.move_id(11),pg_temp.move_id(40),pg_temp.move_id(41),pg_temp.move_day(),null);
end $$;
reset role;

insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id) values
 (pg_temp.move_id(21),pg_temp.move_id(11),'Mobility','','30',6,pg_temp.move_id(2)),
 (pg_temp.move_id(22),pg_temp.move_id(11),'Strength','','30',6,pg_temp.move_id(3));
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
select pg_temp.move_id(id),pg_temp.move_id(11),pg_temp.move_id(kind),pg_temp.move_id(coach),'Coach','Original class','','UTC',
 (pg_temp.move_day()+local_time) at time zone 'UTC', (pg_temp.move_day()+local_time+interval '30 minutes') at time zone 'UTC',6
from (values(31,21,2,time '10:00'),(32,22,3,time '12:00'),(33,21,2,time '14:00')) r(id,kind,coach,local_time);
insert into public.class_bookings(id,gym_id,session_id,member_id,request_id) values
 (pg_temp.move_id(51),pg_temp.move_id(11),pg_temp.move_id(31),pg_temp.move_id(40),pg_temp.move_id(61)),
 (pg_temp.move_id(52),pg_temp.move_id(11),pg_temp.move_id(32),pg_temp.move_id(40),pg_temp.move_id(62));

set local role authenticated;
select pg_temp.move_actor(1);
do $$
declare g uuid:=pg_temp.move_id(11); s uuid:=pg_temp.move_id(31); d date:=pg_temp.move_day();
begin
  if reschedule_booked_class(g,s,1,d+time '12:15',null)<>'booked_member_conflict' then raise exception 'Member overlap was allowed'; end if;
  if reschedule_booked_class(g,s,1,d-1+time '11:00',null)<>'booked_member_ineligible' then raise exception 'Ineligible date was allowed'; end if;
  if reschedule_booked_class(g,s,1,d+time '06:00',null)<>'outside_hours' then raise exception 'Outside hours was allowed'; end if;
  begin
    perform reschedule_booked_class(g,s,1,d+time '14:15',null);
    raise exception 'Instructor overlap was allowed';
  exception when exclusion_violation then null; end;
  if reschedule_booked_class(g,s,1,d+time '11:00',null)<>'rescheduled' then raise exception 'Valid move rejected'; end if;
  if reschedule_booked_class(g,s,1,d+time '16:00',null)<>'stale' then raise exception 'Stale revision was accepted'; end if;
  if reschedule_booked_class(g,s,2,d+time '11:00',null)<>'schedule_unchanged' then raise exception 'Same time was reapplied'; end if;
  begin
    update public.class_bookings set cancelled_at=now() where session_id=s;
    raise exception 'Direct booking tampering enabled';
  exception when insufficient_privilege then null; end;
end $$;

do $$
declare actor int;
begin
  foreach actor in array array[2,4,5] loop
    perform pg_temp.move_actor(actor);
    begin
      perform reschedule_booked_class(pg_temp.move_id(11),pg_temp.move_id(31),2,pg_temp.move_day()+time '16:00',null);
      raise exception 'Unauthorized actor moved a session';
    exception when insufficient_privilege then null; end;
  end loop;
  perform pg_temp.move_actor(1,true);
  begin
    perform reschedule_booked_class(pg_temp.move_id(11),pg_temp.move_id(31),2,pg_temp.move_day()+time '16:00',null);
    raise exception 'Anonymous Auth session moved a class';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$ begin
  if (select count(*) from studio_private.class_schedule_audit where (gym_id,session_id,revision,actor_id)=
      (pg_temp.move_id(11),pg_temp.move_id(31),2,pg_temp.move_id(1)) and previous_start=(pg_temp.move_day()+time '10:00') at time zone 'UTC'
      and revised_start=(pg_temp.move_day()+time '11:00') at time zone 'UTC')<>1
    or (select count(*) from studio_private.class_schedule_audit where gym_id=pg_temp.move_id(11))<>1
    then raise exception 'Audit history missing or inconsistent'; end if;
  if not exists (select from public.class_bookings where (id,gym_id,session_id,member_id,request_id)=
    (pg_temp.move_id(51),pg_temp.move_id(11),pg_temp.move_id(31),pg_temp.move_id(40),pg_temp.move_id(61)) and cancelled_at is null)
    then raise exception 'Original reservation changed'; end if;
  if not exists (select from public.class_sessions where id=pg_temp.move_id(31) and capacity=6 and title='Original class'
    and trainer_id=pg_temp.move_id(2) and ends_at-starts_at=interval '30 minutes') then raise exception 'Published class snapshot changed'; end if;
  if (select count(*) from studio_private.communication_events where (gym_id,recipient,kind,source_id,occurrence)=
    (pg_temp.move_id(11),pg_temp.move_id(4),'class_rescheduled',pg_temp.move_id(51),'2') and visible)<>1
    then raise exception 'Member schedule notification missing or duplicated'; end if;
end $$;
rollback;
