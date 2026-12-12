begin;
create function pg_temp.av_id(n int) returns uuid language sql immutable
as $$ select ('72710000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.av_actor(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.av_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.av_id(n),'role','authenticated','is_anonymous',false)::text,true);
end $$;
create function pg_temp.av_day() returns date language sql stable as $$ select (now() at time zone 'UTC')::date+10 $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.av_id(n),'availability-'||n||'@example.test',now() from generate_series(1,4)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.av_id(11),'Availability fixture','availability-fixture','active'),(pg_temp.av_id(12),'Other availability gym','availability-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.av_id(11),pg_temp.av_id(1),'gym_admin','active'),(pg_temp.av_id(11),pg_temp.av_id(2),'trainer','active'),
  (pg_temp.av_id(11),pg_temp.av_id(3),'trainer','active'),(pg_temp.av_id(11),pg_temp.av_id(4),'member','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.av_id(11),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id)
  values(pg_temp.av_id(21),pg_temp.av_id(11),'Availability class','','30',6,pg_temp.av_id(2));

set local role authenticated;
select pg_temp.av_actor(2);
do $$
declare g uuid:=pg_temp.av_id(11); trainer uuid:=pg_temp.av_id(2); d date:=pg_temp.av_day();
begin
  if save_trainer_availability(g,trainer,null,null,d+time '10:00',d+time '12:00',null,null,false)<>'saved'
    then raise exception 'Trainer could not set own window'; end if;
  if save_trainer_availability(g,trainer,null,null,d+time '11:00',d+time '13:00',null,null,false)<>'overlap'
    then raise exception 'Overlapping window saved'; end if;
  if save_trainer_availability(g,trainer,null,null,d+time '12:00',d+time '14:00',null,null,false)<>'saved'
    then raise exception 'Adjacent half-open windows rejected'; end if;
  begin
    perform save_trainer_availability(g,pg_temp.av_id(3),null,null,d+time '10:00',d+time '12:00',null,null,false);
    raise exception 'Trainer changed other staff availability';
  exception when insufficient_privilege then null; end;
  begin
    update trainer_availability set ends_at=ends_at+interval '1 day';
    raise exception 'Direct timestamp tampering allowed';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
select pg_temp.av_id(31),pg_temp.av_id(11),pg_temp.av_id(21),pg_temp.av_id(2),'Coach','Availability class','','UTC',
  (pg_temp.av_day()+time '10:30') at time zone 'UTC',(pg_temp.av_day()+time '11:00') at time zone 'UTC',6;
do $$ begin
  update public.class_sessions set starts_at=(pg_temp.av_day()+time '14:00') at time zone 'UTC',
    ends_at=(pg_temp.av_day()+time '14:30') at time zone 'UTC' where id=pg_temp.av_id(31);
  raise exception 'Booking schedule moved outside trainer windows';
exception when sqlstate 'PAV01' then null; end $$;
do $$ begin
  if (select starts_at from public.class_sessions where id=pg_temp.av_id(31))<>(pg_temp.av_day()+time '10:30') at time zone 'UTC'
    then raise exception 'Failed reschedule modified existing session'; end if;
end $$;

set local role authenticated;
select pg_temp.av_actor(1);
do $$
declare g uuid:=pg_temp.av_id(11); trainer uuid:=pg_temp.av_id(2); d date:=pg_temp.av_day(); slot uuid; spare uuid;
begin
  select id into slot from trainer_availability where starts_at=(d+time '10:00') at time zone 'UTC';
  select id into spare from trainer_availability where starts_at=(d+time '12:00') at time zone 'UTC';
  if save_trainer_availability(g,trainer,slot,1,null,null,null,null,true)<>'booked_conflict'
    then raise exception 'Cancelled availability covering scheduled session'; end if;
  if save_trainer_availability(g,trainer,spare,1,d+time '12:30',d+time '14:00',null,null,false)<>'saved'
    then raise exception 'Unused availability edit failed'; end if;
  if save_trainer_availability(g,trainer,spare,1,null,null,null,null,true)<>'stale'
    then raise exception 'Stale cancel accepted'; end if;
  if save_trainer_availability(g,trainer,spare,2,null,null,null,null,true)<>'cancelled'
    then raise exception 'Unused availability cancellation failed'; end if;
  if (select cancelled_at from trainer_availability where id=spare) is null then raise exception 'Cancelled history missing'; end if;
  if save_trainer_availability(g,pg_temp.av_id(3),null,null,d+time '10:00',d+time '12:00',null,null,false)<>'saved'
    then raise exception 'Admin cannot manage another active trainer'; end if;
end $$;
select pg_temp.av_actor(2);
do $$ begin
  if exists(select id from trainer_availability where trainer_id=pg_temp.av_id(3)) then raise exception 'Trainer saw another trainer availability'; end if;
end $$;
select pg_temp.av_actor(4);
do $$ begin
  if exists(select id from trainer_availability) then raise exception 'Member saw staff availability'; end if;
  perform save_trainer_availability(pg_temp.av_id(11),pg_temp.av_id(2),null,null,null,null,null,null,false);
  raise exception 'Member changed staff availability';
exception when insufficient_privilege then null; end $$;
reset role;
update public.gym_settings set timezone='America/New_York' where gym_id=pg_temp.av_id(11);
set local role authenticated;
select pg_temp.av_actor(2);
do $$
declare g uuid:=pg_temp.av_id(11); trainer uuid:=pg_temp.av_id(2);
begin
  if save_trainer_availability(g,trainer,null,null,'2027-03-14 02:30','2027-03-14 04:00',null,null,false)<>'invalid_time'
    then raise exception 'Nonexistent local time accepted'; end if;
  if save_trainer_availability(g,trainer,null,null,'2027-11-07 01:30','2027-11-07 02:30',null,null,false)<>'ambiguous_time'
    then raise exception 'Repeated local time guessed'; end if;
  if save_trainer_availability(g,trainer,null,null,'2027-11-07 01:30','2027-11-07 02:30','later',null,false)<>'saved'
    then raise exception 'Explicit later occurrence rejected'; end if;
  if not exists(select id from trainer_availability where starts_at='2027-11-07 06:30Z' and timezone='America/New_York')
    then raise exception 'Wrong occurrence stored'; end if;
end $$;
rollback;
