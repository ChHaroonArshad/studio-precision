-- A read-only role keeps directory relationships out of the authenticated
-- table grants. All joined records are scoped to an active Gym Admin.
create role studio_member_directory_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_member_directory_reader to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_member_directory_reader;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_member_directory_reader;
revoke studio_tenant_policy_reader from current_user;

grant select (gym_id,id,full_name,member_number,status,created_at) on public.members to studio_member_directory_reader;
grant select (gym_id,id,name) on public.membership_plans to studio_member_directory_reader;
grant select (gym_id,id,member_id,plan_id,starts_on,ends_before) on public.membership_assignments to studio_member_directory_reader;
grant select (gym_id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_member_directory_reader;
grant select (gym_id,user_id,role,status) on public.gym_members to studio_member_directory_reader;
grant select (id,full_name) on public.profiles to studio_member_directory_reader;
grant select (gym_id,timezone) on public.gym_settings to studio_member_directory_reader;

create policy advanced_directory_members on public.members for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy advanced_directory_plans on public.membership_plans for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy advanced_directory_terms on public.membership_assignments for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy advanced_directory_trainers on public.trainer_assignments for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy advanced_directory_trainer_roster on public.gym_members for select to studio_member_directory_reader
  using (role='trainer' and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy advanced_directory_trainer_names on public.profiles for select to studio_member_directory_reader
  using (exists(select from public.gym_members gm where gm.user_id=profiles.id and gm.role='trainer'));
create policy advanced_directory_clock on public.gym_settings for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));

create index members_directory_join_date on public.members(gym_id,created_at,id);

create function studio_private.admin_member_directory(p_gym uuid,p_filters jsonb,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  needle text:=lower(coalesce(p_filters->>'search',''));
  account_state text:=coalesce(p_filters->>'status','all');
  term_state text:=coalesce(p_filters->>'membership','all');
  sort_order text:=coalesce(p_filters->>'sort','name');
  plan uuid; trainer uuid; fresh_from date; fresh_to date; zone text; today date;
  lower_bound timestamptz; upper_bound timestamptz;
  plan_options jsonb; trainer_options jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or jsonb_typeof(p_filters) is distinct from 'object'
    or length(needle)>200 or account_state not in ('all','active','archived')
    or term_state not in ('all','current','upcoming','expired','none')
    or sort_order not in ('name','name-desc','number') then raise invalid_parameter_value; end if;
  begin
    plan:=nullif(p_filters->>'plan','')::uuid;
    trainer:=nullif(p_filters->>'trainer','')::uuid;
    if coalesce(p_filters->>'joinedFrom','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      or coalesce(p_filters->>'joinedTo','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then raise invalid_parameter_value; end if;
    fresh_from:=nullif(p_filters->>'joinedFrom','')::date;
    fresh_to:=nullif(p_filters->>'joinedTo','')::date;
  exception when data_exception then raise invalid_parameter_value; end;
  if fresh_from>fresh_to then raise invalid_parameter_value; end if;

  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  lower_bound:=fresh_from::timestamp at time zone zone;
  upper_bound:=(fresh_to+1)::timestamp at time zone zone;

  -- A selected option is included even if it sorts past the normal option limit.
  select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) into plan_options
  from (select id,name from public.membership_plans where gym_id=p_gym
    order by (id is not distinct from plan) desc,name,id limit 201) q;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) into trainer_options
  from (select gm.user_id as id,coalesce(p.full_name,'Trainer '||left(gm.user_id::text,8)) as name
    from public.gym_members gm left join public.profiles p on p.id=gm.user_id
    where gm.gym_id=p_gym and gm.role='trainer' and gm.status='active'
    order by (gm.user_id is not distinct from trainer) desc,name,gm.user_id limit 201) q;

  return jsonb_build_object(
    'plans',plan_options,'trainers',trainer_options,
    'needs_timezone',zone is null and (plan is not null or term_state<>'all' or fresh_from is not null or fresh_to is not null),
    'invalid_selection',
      (plan is not null and not (plan_options @> jsonb_build_array(jsonb_build_object('id',plan))))
      or (trainer is not null and not (trainer_options @> jsonb_build_array(jsonb_build_object('id',trainer)))),
    'rows',coalesce((select jsonb_agg(to_jsonb(q)
      order by case when sort_order='name' then q.full_name end,
        case when sort_order='name-desc' then q.full_name end desc,q.member_number) from (
      select m.id,m.full_name,m.member_number,m.status
      from public.members m
      left join lateral (
        select t.id,t.plan_id,t.starts_on,t.ends_before
        from public.membership_assignments t where (t.gym_id,t.member_id)=(m.gym_id,m.id)
          and (plan is not null or term_state<>'all')
        order by case when t.starts_on<=today and t.ends_before>today then 0 when t.starts_on>today then 1 else 2 end,
          case when t.starts_on>today then t.starts_on end, t.starts_on desc,t.id
        limit 1
      ) t on true
      where m.gym_id=p_gym and (account_state='all' or m.status=account_state)
        and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
        and (plan is null or (today is not null and t.plan_id=plan))
        and (term_state='all' or (today is not null and case term_state
          when 'none' then t.id is null when 'current' then t.starts_on<=today and t.ends_before>today
          when 'upcoming' then t.starts_on>today when 'expired' then t.ends_before<=today end))
        and (fresh_from is null or m.created_at>=lower_bound) and (fresh_to is null or m.created_at<upper_bound)
        and (trainer is null or (
          trainer_options @> jsonb_build_array(jsonb_build_object('id',trainer))
          and exists(select from public.trainer_assignments a
            where (a.gym_id,a.member_id,a.trainer_id)=(p_gym,m.id,trainer) and a.ended_at is null)
        ))
      order by case when sort_order='name' then m.full_name end,
        case when sort_order='name-desc' then m.full_name end desc,m.member_number
      offset ((p_page-1)*20) limit 21
    ) q),'[]'::jsonb)
  );
end $$;

grant create on schema studio_private to studio_member_directory_reader;
alter function studio_private.admin_member_directory(uuid,jsonb,integer) owner to studio_member_directory_reader;
revoke create on schema studio_private from studio_member_directory_reader;
revoke studio_member_directory_reader from current_user;
create function public.admin_member_directory(p_gym uuid,p_filters jsonb,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.admin_member_directory($1,$2,$3)
$$;
revoke all on function public.admin_member_directory(uuid,jsonb,integer),studio_private.admin_member_directory(uuid,jsonb,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_member_directory(uuid,jsonb,integer),studio_private.admin_member_directory(uuid,jsonb,integer)
  to authenticated;
