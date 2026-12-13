begin;
create function pg_temp.retention_id(n int) returns uuid language sql immutable
as $$ select ('74610000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
insert into auth.users(id,email,email_confirmed_at)
  values(pg_temp.retention_id(1),'retention-availability@example.test',now());
insert into public.gyms(id,name,slug,status)
  values(pg_temp.retention_id(10),'Renewal fixture gym','renewal-fixture','active');
insert into public.gym_members(gym_id,user_id,role,status)
  values(pg_temp.retention_id(10),pg_temp.retention_id(1),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.retention_id(10),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,member_number,full_name)
  select pg_temp.retention_id(n),pg_temp.retention_id(10),'QA-'||n,'Synthetic member '||n
  from generate_series(11,14) n;
insert into public.membership_plans(gym_id,id,name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.retention_id(10),pg_temp.retention_id(15),'Monthly fixture',1,1000,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,
    currency_minor_digits,access_state,access_revision,access_changed_at)
  select pg_temp.retention_id(n+10),pg_temp.retention_id(10),pg_temp.retention_id(n),pg_temp.retention_id(15),
    (now() at time zone 'UTC')::date-22,'Monthly fixture',1,1000,'USD',2,state,
    case when state='available' then 0 else 1 end,case when state='available' then null else now() end
  from (values (11,'available'),(12,'available'),(13,'suspended'),(14,'cancelled')) members(n,state);
insert into public.membership_assignments(gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,
    currency_minor_digits,access_state,access_revision,access_changed_at)
  select gym_id,member_id,plan_id,id,ends_before,plan_name,duration_months,price_minor,currency,currency_minor_digits,
    case when id=pg_temp.retention_id(21) then 'available' else 'cancelled' end,
    case when id=pg_temp.retention_id(21) then 0 else 1 end,case when id=pg_temp.retention_id(22) then now() end
  from public.membership_assignments where id in (pg_temp.retention_id(21),pg_temp.retention_id(22));

select set_config('request.jwt.claim.sub',pg_temp.retention_id(1)::text,true),
  set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.retention_id(1),'role','authenticated','is_anonymous',false)::text,true);
set local role authenticated;
do $$
declare report jsonb; actual jsonb; gym uuid:=pg_temp.retention_id(10);
begin
  report:=public.retention_board(gym,'people','renewal','',0);
  select jsonb_agg(entry->>'member_number' order by entry->>'member_number') into actual
    from jsonb_array_elements(report->'rows') entry;
  if actual is distinct from '["QA-12"]'::jsonb
    then raise exception 'Only the usable term with a cancelled successor should be flagged. Observed: %',actual; end if;
  if has_function_privilege('authenticated','studio_private.retention_people(uuid,date,text,text,text,integer)','execute')
    or has_column_privilege('studio_retention_reader','public.membership_assignments','access_state','update')
    or has_column_privilege('studio_retention_reader','public.membership_assignments','price_minor','select')
    then raise exception 'Retention gained access beyond renewal status'; end if;
end $$;
rollback;
