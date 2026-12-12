alter table studio_private.gym_settings_activity
  drop constraint gym_settings_activity_changed_fields_check,
  add constraint gym_settings_activity_changed_fields_check check (
    cardinality(changed_fields) between 1 and 6 and array_position(changed_fields,null) is null
    and changed_fields <@ array['display_name','timezone','currency','opening_hours','attendance_tracking','attendance_grace']::text[]
  );
grant studio_gym_settings_writer,studio_attendance_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_gym_settings_writer,studio_attendance_writer;
grant select(attendance_visits_enabled,attendance_grace_days),update(attendance_visits_enabled,attendance_grace_days)
  on public.gym_settings to studio_gym_settings_writer;

set role studio_gym_settings_writer;
create function studio_private.read_attendance_settings(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return (select jsonb_build_object('enabled',attendance_visits_enabled,'grace_days',attendance_grace_days,'revision',updated_at)
    from public.gym_settings where gym_id=p_gym);
end $$;

create function studio_private.save_attendance_settings(p_gym uuid,p_enabled boolean,p_grace integer,p_expected timestamptz)
returns text language plpgsql volatile security definer set search_path='' as $$
declare original record; changed text[]; saved timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_enabled is null or p_grace is null or p_grace not between 0 and 7 or p_expected is null or not isfinite(p_expected)
    then return 'invalid'; end if;
  select attendance_visits_enabled,attendance_grace_days into original from public.gym_settings
    where gym_id=p_gym and updated_at=p_expected for update;
  if not found then return 'stale'; end if;
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  changed:=array_remove(array[
    case when p_enabled is distinct from original.attendance_visits_enabled then 'attendance_tracking' end,
    case when p_grace is distinct from original.attendance_grace_days then 'attendance_grace' end],null);
  if cardinality(changed)=0 then return 'unchanged'; end if;
  update public.gym_settings set attendance_visits_enabled=p_enabled,attendance_grace_days=p_grace,
    updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') where gym_id=p_gym and updated_at=p_expected returning updated_at into saved;
  if not found then return 'stale'; end if;
  insert into studio_private.gym_settings_activity(gym_id,saved_at,actor_id,changed_fields)
    values(p_gym,saved,studio_private.request_user_id(),changed);
  return 'saved';
end $$;
reset role;

grant select(id,gym_id,member_id,attendance_date,actor_id,previous_in,previous_out,revised_in,revised_out,reason,occurred_at)
  on studio_private.attendance_corrections to studio_attendance_writer;
create policy attendance_correction_staff_read on studio_private.attendance_corrections for select to studio_attendance_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));

set role studio_attendance_writer;
create function studio_private.read_attendance_corrections(p_gym uuid,p_member uuid,p_day date,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_member is null or p_day is null or not isfinite(p_day) or p_page is null or p_page not between 1 and 10000
    then raise invalid_parameter_value; end if;
  return coalesce((select jsonb_agg(to_jsonb(rows) order by rows.occurred_at desc,rows.id) from (
    select c.id,c.occurred_at,c.previous_in,c.previous_out,c.revised_in,c.revised_out,c.reason,
      c.actor_id=(select studio_private.request_user_id()) as corrected_by_you
    from studio_private.attendance_corrections c where c.gym_id=p_gym and c.member_id=p_member and c.attendance_date=p_day
    order by c.occurred_at desc,c.id offset ((p_page-1)*20) limit 21
  ) rows),'[]'::jsonb);
end $$;

-- Keep a previous tracked visit blocking a new check-in even after tracking is turned off.
create or replace function studio_private.record_attendance(p_gym_id uuid,p_member_id uuid,p_expected_date date)
returns text language plpgsql volatile security definer set search_path='' as $$
declare settings record; moment timestamptz; local_day date;
begin
  if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;
  if p_member_id is null then return 'not_eligible'; end if;
  perform studio_private.lock_attendance_visit(p_gym_id,p_member_id);
  if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;
  select timezone,attendance_visits_enabled,attendance_grace_days into settings from public.gym_settings where gym_id=p_gym_id;
  if not found or not exists(select from public.members m where m.gym_id=p_gym_id and m.id=p_member_id and m.status='active')
    then return 'not_eligible'; end if;
  moment:=clock_timestamp();
  local_day:=(moment at time zone settings.timezone)::date;
  if local_day is distinct from p_expected_date then return 'date_changed'; end if;
  if exists(select from public.attendance a where a.gym_id=p_gym_id and a.member_id=p_member_id and a.attendance_date=local_day)
    then return 'already_checked_in'; end if;
  if exists(select from public.attendance a where a.gym_id=p_gym_id and a.member_id=p_member_id and a.session_tracked and a.checked_out_at is null)
    then return 'previous_visit_open'; end if;
  if settings.attendance_visits_enabled and not exists(select from public.membership_assignments t where t.gym_id=p_gym_id and t.member_id=p_member_id
    and t.starts_on<=local_day and t.ends_before>local_day-settings.attendance_grace_days::integer)
    then return 'membership_ineligible'; end if;
  insert into public.attendance(gym_id,member_id,timezone,checked_in_at,session_tracked)
    values(p_gym_id,p_member_id,settings.timezone,moment,settings.attendance_visits_enabled) on conflict do nothing;
  return case when found then 'recorded' else 'already_checked_in' end;
end $$;

reset role;
revoke create on schema studio_private from studio_gym_settings_writer,studio_attendance_writer;
revoke studio_gym_settings_writer,studio_attendance_writer from current_user;

create function public.read_attendance_settings(p_gym uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.read_attendance_settings($1) $$;
create function public.save_attendance_settings(p_gym uuid,p_enabled boolean,p_grace integer,p_expected timestamptz)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.save_attendance_settings($1,$2,$3,$4) $$;
create function public.read_attendance_corrections(p_gym uuid,p_member uuid,p_day date,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.read_attendance_corrections($1,$2,$3,$4) $$;
revoke all on function public.read_attendance_settings(uuid),studio_private.read_attendance_settings(uuid),
  public.save_attendance_settings(uuid,boolean,integer,timestamptz),studio_private.save_attendance_settings(uuid,boolean,integer,timestamptz),
  public.read_attendance_corrections(uuid,uuid,date,integer),studio_private.read_attendance_corrections(uuid,uuid,date,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.read_attendance_settings(uuid),studio_private.read_attendance_settings(uuid),
  public.save_attendance_settings(uuid,boolean,integer,timestamptz),studio_private.save_attendance_settings(uuid,boolean,integer,timestamptz),
  public.read_attendance_corrections(uuid,uuid,date,integer),studio_private.read_attendance_corrections(uuid,uuid,date,integer)
  to authenticated;

grant select(checked_in_at,checked_out_at,session_tracked) on public.attendance to studio_report_reader;
grant studio_report_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_report_reader;
set role studio_report_reader;

create or replace function studio_private.attendance_frequency(p_gym uuid,p_from date,p_to date,p_plan uuid,p_page integer)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare zone text; report jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or p_from is null or p_to is null
    or p_from < date '0001-01-01' or p_to > date '9999-12-31' or p_from > p_to or p_to-p_from > 365
    then raise invalid_parameter_value; end if;
  if not studio_private.consume_operation_budget('report') then return '{"kind":"limited"}'; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return '{"kind":"unconfigured"}'; end if;
  if p_to > (statement_timestamp() at time zone zone)::date then raise invalid_parameter_value; end if;
  if p_plan is not null and not exists(select from public.membership_plans where gym_id=p_gym and id=p_plan)
    then return '{"kind":"plan_unavailable"}'; end if;
  with visits as materialized (
    select a.member_id,a.session_tracked,a.checked_out_at,
      extract(epoch from (a.checked_out_at-a.checked_in_at))/60 as minutes
    from public.attendance a
    where a.gym_id=p_gym and a.attendance_date between p_from and p_to
      and (p_plan is null or exists(select from public.membership_assignments t
        where (t.gym_id,t.member_id,t.plan_id)=(a.gym_id,a.member_id,p_plan)
          and a.attendance_date>=t.starts_on and a.attendance_date<t.ends_before))
  ), totals as (
    select count(*) as visits, count(checked_out_at) as completed,
      count(*) filter(where session_tracked and checked_out_at is null) as open,
      count(*) filter(where checked_out_at is null) as unknown_durations,
      count(minutes) as known_durations, round(sum(minutes),2) as known_minutes,round(avg(minutes),2) as average_minutes
    from visits
  ), ranked as (
    select m.id,m.full_name,m.member_number,count(*) as visits from visits v
    join public.members m on m.gym_id=p_gym and m.id=v.member_id
    group by m.id,m.full_name,m.member_number
    order by visits desc,m.id offset ((p_page-1)*20) limit 21
  )
  select jsonb_build_object('kind','ready','totals',(select to_jsonb(totals) from totals),
    'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.visits desc,r.id) from ranked r),'[]'),
    'plans',coalesce((select jsonb_agg(to_jsonb(p) order by p.name,p.id) from (
      select id,name from public.membership_plans where gym_id=p_gym order by (id=p_plan) desc nulls last,name,id limit 200
    ) p),'[]'))
    into report;
  return report;
end $$;
reset role;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;
