grant select (member_id) on public.attendance to studio_report_reader;
grant select (gym_id,id,full_name,member_number) on public.members to studio_report_reader;
grant select (gym_id,id,name) on public.membership_plans to studio_report_reader;
create policy report_member_identity on public.members for select to studio_report_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_plan_catalogue on public.membership_plans for select to studio_report_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));

grant studio_report_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_report_reader;
set local role studio_report_reader;
create function studio_private.attendance_frequency(p_gym uuid,p_from date,p_to date,p_plan uuid,p_page integer)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare zone text;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or p_from is null or p_to is null
    or p_from < date '0001-01-01' or p_to > date '9999-12-31' or p_from > p_to then raise invalid_parameter_value; end if;
  if p_to-p_from > 365 then raise invalid_parameter_value; end if;
  if not studio_private.consume_operation_budget('report') then return '{"kind":"limited"}'; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return '{"kind":"unconfigured"}'; end if;
  if p_to > (statement_timestamp() at time zone zone)::date then raise invalid_parameter_value; end if;
  if p_plan is not null and not exists(select from public.membership_plans where gym_id=p_gym and id=p_plan)
    then return '{"kind":"plan_unavailable"}'; end if;
  return jsonb_build_object('kind','ready',
    'plans', (select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]') from (
      select id,name from public.membership_plans where gym_id=p_gym
      order by (id=p_plan) desc nulls last,name,id limit 200
    ) q),
    'rows', (select coalesce(jsonb_agg(to_jsonb(q) order by q.visits desc,q.id),'[]') from (
      select m.id,m.full_name,m.member_number,count(*) as visits from public.attendance a
      join public.members m on (m.gym_id,m.id)=(a.gym_id,a.member_id)
      where a.gym_id=p_gym and a.attendance_date between p_from and p_to
        and (p_plan is null or exists(select from public.membership_assignments t
          where (t.gym_id,t.member_id,t.plan_id)=(a.gym_id,a.member_id,p_plan)
            and a.attendance_date >= t.starts_on and a.attendance_date < t.ends_before))
      group by m.id,m.full_name,m.member_number
      order by visits desc,m.id offset ((p_page-1)*20) limit 21
    ) q));
end $$;
revoke all on function studio_private.attendance_frequency(uuid,date,date,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.attendance_frequency(uuid,date,date,uuid,integer) to authenticated;
reset role;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;

create function public.attendance_frequency(p_gym uuid,p_from date,p_to date,p_plan uuid,p_page integer)
returns jsonb language sql volatile security invoker set search_path='' as $$select studio_private.attendance_frequency($1,$2,$3,$4,$5)$$;
revoke all on function public.attendance_frequency(uuid,date,date,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.attendance_frequency(uuid,date,date,uuid,integer) to authenticated;
