-- Keep membership access in the Trainer directory's existing restricted reader.
grant select(gym_id,member_id,plan_id,plan_name,starts_on,ends_before,access_state) on public.membership_assignments
  to studio_trainer_directory_reader;
grant select(gym_id,timezone) on public.gym_settings to studio_trainer_directory_reader;
grant studio_trainer_directory_reader to current_user with inherit false,set true;
create policy trainer_directory_terms on public.membership_assignments for select to studio_trainer_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'trainer') and access_state='available'
    and exists(select from public.trainer_assignments a where
      (a.gym_id,a.member_id)=(membership_assignments.gym_id,membership_assignments.member_id)
      and a.ended_at is null and a.trainer_id=(select studio_private.request_user_id())));
create policy trainer_directory_clock on public.gym_settings for select to studio_trainer_directory_reader
  using(studio_private.has_active_gym_access(gym_id,'trainer'));
grant create on schema studio_private to studio_trainer_directory_reader;
set role studio_trainer_directory_reader;
create function studio_private.trainer_membership_roster(p_gym uuid,p_search text,p_plan uuid,p_expiry integer,p_page integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); today date; needle text:=lower(coalesce(btrim(p_search),''));
begin
  if not studio_private.has_active_gym_access(p_gym,'trainer') then raise insufficient_privilege; end if;
  if length(needle)>200 or p_page is null or p_page not between 1 and 10000 or (p_expiry is not null and p_expiry not in (7,30))
    then raise invalid_parameter_value; end if;
  select (statement_timestamp() at time zone timezone)::date into today from public.gym_settings where gym_id=p_gym;
  return (
    with assigned as materialized (
      select m.id,m.full_name,m.member_number,a.assigned_at,term.plan_id,term.plan_name,term.ends_before
      from public.trainer_assignments a
      join public.members m on (m.gym_id,m.id)=(a.gym_id,a.member_id) and m.status='active'
      left join public.membership_assignments term on (term.gym_id,term.member_id)=(m.gym_id,m.id)
        and term.access_state='available' and term.starts_on<=today and term.ends_before>today
      where a.gym_id=p_gym and a.trainer_id=caller and a.ended_at is null
    ), options as (
      select plan_id id,max(plan_name) name from assigned where plan_id is not null
        group by plan_id order by (plan_id is not distinct from p_plan) desc,max(plan_name),plan_id limit 201
    )
    select jsonb_build_object(
      'timezone_ready',today is not null,
      'plans',coalesce((select jsonb_agg(to_jsonb(o) order by o.name,o.id) from options o),'[]'::jsonb),
      'rows',coalesce((select jsonb_agg(to_jsonb(m) order by m.full_name,m.member_number,m.id) from (
        select id,full_name,member_number,assigned_at,plan_name,ends_before from assigned
        where (needle='' or strpos(lower(full_name),needle)>0 or strpos(lower(member_number),needle)>0)
          and (p_plan is null or plan_id=p_plan)
          and (p_expiry is null or ends_before<=today+p_expiry)
        order by full_name,member_number,id offset ((p_page-1)*20) limit 21
      ) m),'[]'::jsonb)
    )
  );
end $$;
reset role;
revoke create on schema studio_private from studio_trainer_directory_reader;
revoke studio_trainer_directory_reader from current_user;

create function public.trainer_membership_roster(p_gym uuid,p_search text,p_plan uuid,p_expiry integer,p_page integer) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.trainer_membership_roster($1,$2,$3,$4,$5) $$;
revoke all on function public.trainer_membership_roster(uuid,text,uuid,integer,integer),
  studio_private.trainer_membership_roster(uuid,text,uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.trainer_membership_roster(uuid,text,uuid,integer,integer),
  studio_private.trainer_membership_roster(uuid,text,uuid,integer,integer) to authenticated;
