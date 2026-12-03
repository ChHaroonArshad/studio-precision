create role studio_retention_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_retention_reader to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_retention_reader;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_retention_reader;
revoke studio_tenant_policy_reader from current_user;
grant studio_operation_budget_writer to current_user with inherit true,set false;
grant execute on function studio_private.consume_operation_budget(text) to studio_retention_reader;
revoke studio_operation_budget_writer from current_user;

grant select(gym_id,timezone) on public.gym_settings to studio_retention_reader;
grant select(gym_id,id,full_name,member_number,status) on public.members to studio_retention_reader;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_retention_reader;
grant select(id,full_name) on public.profiles to studio_retention_reader;
grant select(gym_id,member_id,attendance_date) on public.attendance to studio_retention_reader;
grant select(gym_id,member_id,starts_on,ends_before) on public.membership_assignments to studio_retention_reader;
grant select(gym_id,member_id,scheduled_on,completed_at,ended_at) on public.workout_assignments to studio_retention_reader;
grant select(gym_id,id,title) on public.class_types to studio_retention_reader;
grant select(gym_id,id,type_id,trainer_id,starts_at,ends_at,capacity,cancelled_at) on public.class_sessions to studio_retention_reader;
grant select(gym_id,session_id,member_id,cancelled_at) on public.class_bookings to studio_retention_reader;
grant select(gym_id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_retention_reader;
grant select(gym_id,created_at) on studio_private.crm_leads to studio_retention_reader;
grant select(gym_id,occurred_at,kind) on studio_private.crm_activity to studio_retention_reader;

do $$
declare relation text;
begin
  foreach relation in array array['public.gym_settings','public.members','public.gym_members','public.attendance',
    'public.membership_assignments','public.workout_assignments','public.class_types','public.class_sessions',
    'public.class_bookings','public.trainer_assignments','studio_private.crm_leads','studio_private.crm_activity'] loop
    execute format('create policy retention_admin on %s for select to studio_retention_reader using(studio_private.has_active_gym_access(gym_id,''gym_admin''))',relation);
  end loop;
end $$;
create policy retention_trainer_name on public.profiles for select to studio_retention_reader using(
  exists(select from public.gym_members gm where gm.user_id=profiles.id and gm.role='trainer' and gm.status='active'));
create index crm_leads_created on studio_private.crm_leads(gym_id,created_at);
create index crm_activity_conversion_time on studio_private.crm_activity(gym_id,occurred_at) where kind='convert';

create function studio_private.retention_people(p_gym uuid,p_today date,p_zone text,p_signal text,p_search text,p_offset integer)
returns jsonb language sql stable set search_path='' as $$
  with candidates as materialized (
    select m.id,m.full_name,m.member_number from public.members m where (m.gym_id,m.status)=(p_gym,'active')
      and (p_search='' or strpos(lower(m.full_name),lower(p_search))>0 or strpos(lower(m.member_number),lower(p_search))>0)
  ), visits as (
    select a.member_id,count(*) filter(where a.attendance_date>=p_today-28) recent,
      count(*) filter(where a.attendance_date<p_today-28) previous
    from public.attendance a join candidates m on m.id=a.member_id where a.gym_id=p_gym
      and a.attendance_date>=p_today-56 and a.attendance_date<p_today group by a.member_id
  ), practice as (
    select w.member_id,count(*) scheduled,count(w.completed_at) completed,count(*) filter(where w.completed_at is null) unfinished
    from public.workout_assignments w join candidates m on m.id=w.member_id where w.gym_id=p_gym and w.ended_at is null
      and w.scheduled_on>=p_today-28 and w.scheduled_on<p_today group by w.member_id
  ), classes as (
    select b.member_id,count(*) filter(where s.starts_at>=((p_today-28)::timestamp at time zone p_zone)) recent,
      count(*) filter(where s.starts_at<((p_today-28)::timestamp at time zone p_zone)) previous
    from public.class_sessions s join public.class_bookings b on (s.gym_id,s.id)=(b.gym_id,b.session_id)
    join candidates m on m.id=b.member_id where s.gym_id=p_gym and s.cancelled_at is null and b.cancelled_at is null
      and s.starts_at>=((p_today-56)::timestamp at time zone p_zone) and s.ends_at<=(p_today::timestamp at time zone p_zone)
    group by b.member_id
  ), activity as (
    select m.id,m.full_name,m.member_number,coalesce(v.recent,0) recent_visits,coalesce(v.previous,0) previous_visits,
      coalesce(w.scheduled,0) scheduled_workouts,coalesce(w.completed,0) completed_workouts,coalesce(w.unfinished,0) unfinished_workouts,
      coalesce(c.recent,0) recent_bookings,coalesce(c.previous,0) previous_bookings,term.ends_before,
      case when term.ends_before is not null then exists(select from public.membership_assignments next
        where (next.gym_id,next.member_id,next.starts_on)=(p_gym,m.id,term.ends_before)) else false end has_renewal
    from candidates m left join visits v on v.member_id=m.id left join practice w on w.member_id=m.id left join classes c on c.member_id=m.id
    left join lateral (select t.ends_before from public.membership_assignments t where (t.gym_id,t.member_id)=(p_gym,m.id)
      and t.starts_on<=p_today and t.ends_before>p_today order by t.starts_on desc limit 1) term on true
  ), evidence as (
    select a.*,array_remove(array[
      case when a.ends_before<=p_today+14 and not a.has_renewal then 'renewal' end,
      case when a.previous_visits>=2 and a.recent_visits*2<=a.previous_visits then 'attendance' end,
      case when a.unfinished_workouts>=2 then 'workouts' end,
      case when a.previous_bookings>=2 and a.recent_bookings*2<=a.previous_bookings then 'classes' end
    ],null) signals from activity a
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.full_name,r.member_number,r.id),'[]') from (
    select * from evidence e where p_signal='all' or (p_signal='attention' and cardinality(e.signals)>0) or p_signal=any(e.signals)
    order by e.full_name,e.member_number,e.id limit 13 offset p_offset
  ) r
$$;

create function studio_private.retention_operations(p_gym uuid,p_today date,p_zone text,p_view text,p_offset integer)
returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb; start_at timestamptz:=((p_today-28)::timestamp at time zone p_zone);
  end_at timestamptz:=(p_today::timestamp at time zone p_zone);
begin
  case p_view
    when 'classes' then
      select coalesce(jsonb_agg(to_jsonb(z) order by z.sessions desc,z.title,z.id),'[]') into result from (
        select t.id,t.title,count(*) sessions,sum(s.capacity) seats,sum(r.bookings) bookings,
          count(*) filter(where r.bookings>=s.capacity) full_sessions
        from public.class_sessions s join public.class_types t on (t.gym_id,t.id)=(s.gym_id,s.type_id)
        cross join lateral (select count(*) bookings from public.class_bookings b
          where (b.gym_id,b.session_id)=(s.gym_id,s.id) and b.cancelled_at is null) r
        where s.gym_id=p_gym and s.starts_at>=start_at and s.ends_at<=end_at and s.cancelled_at is null
        group by t.id,t.title order by sessions desc,t.title,t.id limit 13 offset p_offset
      ) z;
    when 'trainers' then
      select coalesce(jsonb_agg(to_jsonb(z) order by z.assigned desc,z.name,z.id),'[]') into result from (
        select gm.user_id id,coalesce(p.full_name,'Studio trainer') name,workload.assigned,classes.upcoming
        from public.gym_members gm left join public.profiles p on p.id=gm.user_id
        cross join lateral (select count(*) assigned from public.trainer_assignments a join public.members m
          on (m.gym_id,m.id)=(a.gym_id,a.member_id) where (a.gym_id,a.trainer_id,m.status)=(gm.gym_id,gm.user_id,'active') and a.ended_at is null) workload
        cross join lateral (select count(*) upcoming from public.class_sessions s where (s.gym_id,s.trainer_id)=(gm.gym_id,gm.user_id)
          and s.cancelled_at is null and s.starts_at>=statement_timestamp() and s.starts_at<((p_today+7)::timestamp at time zone p_zone)) classes
        where (gm.gym_id,gm.role,gm.status)=(p_gym,'trainer','active')
        order by assigned desc,name,id limit 13 offset p_offset
      ) z;
    when 'leads' then
      select jsonb_agg(to_jsonb(z) order by z.starts_on) into result from (
        select dates.starts_on,dates.starts_on+7 ends_before,counts.leads,conversions.converted
        from (select p_today-28+i*7 starts_on from generate_series(0,3) i) dates
        cross join lateral (select count(*) leads from studio_private.crm_leads l where l.gym_id=p_gym
          and l.created_at>=(dates.starts_on::timestamp at time zone p_zone)
          and l.created_at<((dates.starts_on+7)::timestamp at time zone p_zone)) counts
        cross join lateral (select count(*) converted from studio_private.crm_activity a where (a.gym_id,a.kind)=(p_gym,'convert')
          and a.occurred_at>=(dates.starts_on::timestamp at time zone p_zone)
          and a.occurred_at<((dates.starts_on+7)::timestamp at time zone p_zone)) conversions
      ) z;
  end case;
  return result;
end $$;

create function studio_private.retention_board(p_gym uuid,p_view text,p_signal text,p_search text,p_offset integer)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare zone text; today date; rows jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_view is null or p_view not in ('people','classes','trainers','leads') or p_signal is null
    or p_signal not in ('all','attention','renewal','attendance','workouts','classes')
    or p_offset is null or p_offset not between 0 and 12000 or length(coalesce(p_search,''))>100 then raise invalid_parameter_value; end if;
  if not studio_private.consume_operation_budget('report') then return jsonb_build_object('kind','limited'); end if;
  select s.timezone into zone from public.gym_settings s where s.gym_id=p_gym;
  if zone is null then return jsonb_build_object('kind','settings_required'); end if;
  today:=(statement_timestamp() at time zone zone)::date;
  if p_view='people' then rows:=studio_private.retention_people(p_gym,today,zone,p_signal,coalesce(p_search,''),p_offset);
  else rows:=studio_private.retention_operations(p_gym,today,zone,p_view,p_offset); end if;
  return jsonb_build_object('kind','ready','today',today,'timezone',zone,'rows',rows);
end $$;

grant create on schema studio_private to studio_retention_reader;
revoke all on function studio_private.retention_people(uuid,date,text,text,text,integer),
  studio_private.retention_operations(uuid,date,text,text,integer),studio_private.retention_board(uuid,text,text,text,integer)
  from public,anon,authenticated,service_role;
grant execute on function studio_private.retention_board(uuid,text,text,text,integer) to authenticated;
alter function studio_private.retention_people(uuid,date,text,text,text,integer) owner to studio_retention_reader;
alter function studio_private.retention_operations(uuid,date,text,text,integer) owner to studio_retention_reader;
alter function studio_private.retention_board(uuid,text,text,text,integer) owner to studio_retention_reader;
revoke create on schema studio_private from studio_retention_reader;
revoke studio_retention_reader from current_user;

create function public.retention_board(p_gym uuid,p_view text,p_signal text,p_search text,p_offset integer)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select studio_private.retention_board($1,$2,$3,$4,$5)
$$;
revoke all on function public.retention_board(uuid,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.retention_board(uuid,text,text,text,integer) to authenticated;
