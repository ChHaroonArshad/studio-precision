begin;
create function pg_temp.mid(n int) returns uuid language sql immutable
  as $$ select ('74530000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.actor(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.mid(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.mid(n),'role','authenticated','is_anonymous',false)::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.mid(n),'attrition-fixture-'||n||'@example.test',now() from generate_series(1,3)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.mid(11),'Attrition fixture','attrition-fixture','active'),(pg_temp.mid(12),'Other attrition gym','attrition-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.mid(11),pg_temp.mid(1),'gym_admin','active'),(pg_temp.mid(11),pg_temp.mid(2),'member','active'),
  (pg_temp.mid(12),pg_temp.mid(3),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.mid(11),'Asia/Karachi','USD','[null,null,null,null,null,null,null]'),
  (pg_temp.mid(12),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,member_number,full_name,created_at,status)
select pg_temp.mid(20+n),pg_temp.mid(11),'ATTR-'||n,'Fixture member '||n,
  case when n=6 then '2024-02-10 00:00+00'::timestamptz else '2024-01-01 00:00+00'::timestamptz end,
  case when n=5 then 'archived' else 'active' end
from generate_series(1,8)n;
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits) values
  (pg_temp.mid(31),pg_temp.mid(11),'Attrition fixture plan',1,1000,'USD',2),
  (pg_temp.mid(32),pg_temp.mid(11),'Fixture renewal plan',1,1000,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits,created_at)
select pg_temp.mid(40+n),pg_temp.mid(11),pg_temp.mid(20+n),pg_temp.mid(31),
  case when n in (1,2,6,7,8) then date '2024-02-01' else date '2024-01-28' end,
  'Snapshot fixture',1,1000,'USD',2,case n
    when 6 then '2024-02-10 00:00+00'::timestamptz when 7 then '2024-01-31 20:00+00'::timestamptz else '2024-01-25 00:00+00'::timestamptz end
from generate_series(1,8)n;
insert into public.membership_assignments(id,gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,
  price_minor,currency,currency_minor_digits,created_at) values
  (pg_temp.mid(49),pg_temp.mid(11),pg_temp.mid(28),pg_temp.mid(32),pg_temp.mid(48),'2024-03-01','Next plan',1,1000,'USD',2,'2024-02-29 18:00+00');
insert into studio_private.membership_access_events(gym_id,member_id,term_id,revision,action,previous_state,resulting_state,reason,actor_id,effective_at) values
  (pg_temp.mid(11),pg_temp.mid(22),pg_temp.mid(42),1,'suspend','current','suspended','Fixture hold',pg_temp.mid(1),'2024-02-29 18:59+00'),
  (pg_temp.mid(11),pg_temp.mid(23),pg_temp.mid(43),1,'cancel','current','cancelled','Fixture cancellation',pg_temp.mid(1),'2024-02-10 18:00+00');
insert into studio_private.member_archival_events(gym_id,member_id,actor_id,reason,archived_at)
  values(pg_temp.mid(11),pg_temp.mid(25),pg_temp.mid(1),'Fixture archive','2024-02-15 00:00+00');
set local role authenticated;
select pg_temp.actor(1);
do $$
declare g uuid:=pg_temp.mid(11); result jsonb;
begin
  result:=public.gym_report(g,'2024-02-01','2024-02-29')->'attrition';
  if result is distinct from '[{"month":"2024-02-01","through":"2024-02-29","opening":6,"retained":2,
    "suspended":1,"cancelled":1,"expired":1,"archived":1,"attrition_percent":66.67}]'::jsonb then
    raise exception 'Gym-local month boundaries or opening cohort calculation incorrect: %',result;
  end if;
  if public.gym_report_plan(g,'2024-02-01','2024-02-29',pg_temp.mid(31))->'attrition' is distinct from result
    then raise exception 'Plan opening cohort diverged'; end if;
  if public.gym_report(g,'2024-02-02','2024-02-29')->'attrition' is distinct from '[]'::jsonb
    then raise exception 'An incomplete month was counted'; end if;
end $$;
select pg_temp.actor(2);
do $$ begin perform public.gym_report(pg_temp.mid(11),'2024-02-01','2024-02-29');
  raise exception 'Member could read attrition'; exception when insufficient_privilege then null; end $$;
select pg_temp.actor(3);
do $$ begin perform public.gym_report(pg_temp.mid(11),'2024-02-01','2024-02-29');
  raise exception 'Cross-gym attrition was permitted'; exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin if has_function_privilege('authenticated','studio_private.gym_membership_attrition(uuid,date,date,uuid)','execute')
  then raise exception 'Helper is executable directly'; end if; end $$;
rollback;
