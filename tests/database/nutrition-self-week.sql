begin;
create function pg_temp.week_id(n int) returns uuid language sql immutable as $$
  select ('74630000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.week_id(n),'nutrition-week-'||n||'@example.test',now() from generate_series(1,3)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.week_id(10),'Week fixture','week-fixture','active'),(pg_temp.week_id(20),'Other week fixture','week-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.week_id(10),pg_temp.week_id(1),'member','active'),(pg_temp.week_id(10),pg_temp.week_id(2),'member','active'),
  (pg_temp.week_id(10),pg_temp.week_id(3),'trainer','active');
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.week_id(11),pg_temp.week_id(10),pg_temp.week_id(1),'NW-11','First fixture'),
  (pg_temp.week_id(12),pg_temp.week_id(10),pg_temp.week_id(2),'NW-12','Second fixture');
insert into studio_private.nutrition_diary(gym_id,member_id,id,day,meal)
  select pg_temp.week_id(10),pg_temp.week_id(member),pg_temp.week_id(entry),(now() at time zone 'UTC')::date-offset_days,'water'
  from (values (11,31,0),(11,32,6),(11,33,7),(11,34,1),(12,35,0)) f(member,entry,offset_days);
insert into studio_private.nutrition_diary_revisions(gym_id,entry_id,version,portion,voided)
 select pg_temp.week_id(10),pg_temp.week_id(entry),version,portion,voided
 from (values (31,1,100,false),(31,2,125,false),(32,1,250,false),(33,1,900,false),(34,1,800,false),(34,2,800,true),(35,1,999,false))
 f(entry,version,portion,voided);
select set_config('request.jwt.claim.sub',pg_temp.week_id(1)::text,true),
  set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.week_id(1),'role','authenticated','is_anonymous',false)::text,true);
set local role authenticated;
do $$
declare g uuid:=pg_temp.week_id(10); today date:=(now() at time zone 'UTC')::date; report jsonb;
begin
  report:=public.nutrition_self_week(g,today);
  if report->>'days_logged' is distinct from '2' or report#>>'{totals,water}' is distinct from '375'
    then raise exception 'Week includes another member, an old revision, or a date outside the seven days'; end if;
  begin perform public.nutrition_self_week(pg_temp.week_id(20),today);
    raise exception 'Cross-gym summary accepted'; exception when insufficient_privilege then null; end;
  begin perform public.nutrition_self_week(g,today+1);
    raise exception 'Future diary summary accepted'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.week_id(3)::text,true),
  set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.week_id(3),'role','authenticated','is_anonymous',false)::text,true);
do $$ begin perform public.nutrition_self_week(pg_temp.week_id(10),(now() at time zone 'UTC')::date);
  raise exception 'Trainer could read the personal weekly summary'; exception when insufficient_privilege then null; end $$;
rollback;
