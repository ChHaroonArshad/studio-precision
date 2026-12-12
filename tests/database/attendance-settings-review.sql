begin;
create function pg_temp.review_id(n int) returns uuid language sql immutable
  as $$ select ('69820000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.review_actor(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.review_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.review_id(n),'role','authenticated',
      'is_anonymous',false,'amr',jsonb_build_array(jsonb_build_object('method','password')))::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.review_id(n),'visit-review-'||n||'@example.test',now() from generate_series(1,3) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.review_id(11),'Visit review','visit-review-fixture','active'),
  (pg_temp.review_id(12),'Other review','visit-review-foreign','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.review_id(11),pg_temp.review_id(1),'gym_admin','active'),
  (pg_temp.review_id(12),pg_temp.review_id(2),'gym_admin','active'),
  (pg_temp.review_id(11),pg_temp.review_id(3),'member','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.review_id(11),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,member_number,full_name) values
  (pg_temp.review_id(21),pg_temp.review_id(11),'REV-21','Open visit and legacy check-in'),
  (pg_temp.review_id(22),pg_temp.review_id(11),'REV-22','Completed visit');
insert into public.attendance(gym_id,member_id,timezone,checked_in_at,checked_out_at,session_tracked) values
  (pg_temp.review_id(11),pg_temp.review_id(21),'UTC',((now() at time zone 'UTC')::date-2)::timestamp at time zone 'UTC',null,false),
  (pg_temp.review_id(11),pg_temp.review_id(21),'UTC',((now() at time zone 'UTC')::date-1)::timestamp at time zone 'UTC',null,true),
  (pg_temp.review_id(11),pg_temp.review_id(22),'UTC',((now() at time zone 'UTC')::date-1)::timestamp at time zone 'UTC',
   (((now() at time zone 'UTC')::date-1)::timestamp at time zone 'UTC')+interval '1 hour',true);

set local role authenticated;
select pg_temp.review_actor(1);
do $review$
declare g uuid:=pg_temp.review_id(11); m uuid:=pg_temp.review_id(22);
  today date:=(now() at time zone 'UTC')::date; previous timestamptz; started timestamptz; ended timestamptz; result jsonb;
begin
  previous:=(public.read_attendance_settings(g)->>'revision')::timestamptz;
  if previous is null or public.save_attendance_settings(g,true,8,previous) is distinct from 'invalid'
    or public.save_attendance_settings(g,true,2,previous) is distinct from 'saved'
    or public.save_attendance_settings(g,false,0,previous) is distinct from 'stale'
    then raise exception 'Attendance settings validation or optimistic concurrency failed'; end if;
  if public.save_attendance_settings(g,false,2,(public.read_attendance_settings(g)->>'revision')::timestamptz) is distinct from 'saved'
    then raise exception 'Turning tracking off failed'; end if;
  if public.record_attendance(g,pg_temp.review_id(21),today) is distinct from 'previous_visit_open'
    then raise exception 'Turning tracking off bypassed the previous open visit restriction'; end if;
  select checked_in_at,checked_out_at into strict started,ended from public.attendance where member_id=m;
  if public.correct_attendance_visit(g,m,today-1,started,ended,started,ended+interval '15 minutes','Adjust witnessed departure') is distinct from 'corrected'
    then raise exception 'Correction fixture was not saved'; end if;
  result:=public.read_attendance_corrections(g,m,today-1,1);
  if jsonb_array_length(result)<>1 or result->0->>'reason' is distinct from 'Adjust witnessed departure'
    or result->0->>'corrected_by_you' is distinct from 'true' or (result->0) ? 'actor_id'
    or public.read_attendance_corrections(g,m,today-1,2) is distinct from '[]'::jsonb
    then raise exception 'Correction read, attribution or pagination failed'; end if;
  result:=public.attendance_frequency(g,today-3,today,null,1)->'totals';
  if result is distinct from '{"visits":3,"completed":1,"open":1,"known_durations":1,"unknown_durations":2,"known_minutes":75,"average_minutes":75}'::jsonb
    then raise exception 'Visit totals included unknown minutes or failed reconciliation: %',result; end if;
  result:=public.attendance_frequency(g,today,today,null,1)->'totals';
  if result->>'visits' is distinct from '0' or result->>'average_minutes' is not null then
    raise exception 'Empty period created a fictitious average'; end if;
end
$review$;

do $$ declare n int; begin
  foreach n in array array[2,3] loop
    perform pg_temp.review_actor(n);
    begin
      perform public.read_attendance_corrections(pg_temp.review_id(11),pg_temp.review_id(22),(now() at time zone 'UTC')::date-1,1);
      raise exception 'Wrong-gym or member actor read correction history';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.save_attendance_settings(pg_temp.review_id(11),false,0,now());
      raise exception 'Wrong-gym or member actor changed settings';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;
do $$ begin
  if not exists(select from public.gym_settings where gym_id=pg_temp.review_id(11) and timezone='UTC' and currency='USD'
    and opening_hours='[null,null,null,null,null,null,null]' and not attendance_visits_enabled and attendance_grace_days=2)
    or (select count(*) from studio_private.gym_settings_activity where gym_id=pg_temp.review_id(11) and actor_id=pg_temp.review_id(1)
      and changed_fields <@ array['attendance_tracking','attendance_grace']::text[])<>2
    or has_column_privilege('authenticated','public.gym_settings','attendance_grace_days','UPDATE')
    or has_function_privilege('anon','public.read_attendance_corrections(uuid,uuid,date,integer)','EXECUTE')
    then raise exception 'Settings audit, unrelated data or ACL changed unexpectedly'; end if;
end $$;
rollback;
