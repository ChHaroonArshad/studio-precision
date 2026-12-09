-- Track only tenant status. The initial row records the state at activation, without backdating it.
create table studio_private.platform_gym_status_history (
  id bigint generated always as identity primary key,
  gym_id uuid not null references public.gyms(id) on delete restrict,
  recorded_at timestamptz not null default clock_timestamp(),
  status text not null check (status in ('active','suspended'))
);
alter table studio_private.platform_gym_status_history enable row level security;
revoke all on studio_private.platform_gym_status_history from public,anon,authenticated,service_role;
grant select(id,gym_id,recorded_at,status) on studio_private.platform_gym_status_history to studio_platform_reader;
grant insert(gym_id,status) on studio_private.platform_gym_status_history to studio_platform_writer;
create policy platform_status_history_reader on studio_private.platform_gym_status_history for select to studio_platform_reader using (true);
create policy platform_status_history_writer on studio_private.platform_gym_status_history for insert to studio_platform_writer with check (true);
create index platform_gym_status_history_gym_time on studio_private.platform_gym_status_history(gym_id,recorded_at,id);
insert into studio_private.platform_gym_status_history(gym_id,recorded_at,status)
  select id,statement_timestamp(),status from public.gyms;

grant studio_platform_reader,studio_platform_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_platform_reader,studio_platform_writer;
grant select (created_at) on public.gyms to studio_platform_reader;
set local role studio_platform_writer;
create function studio_private.capture_platform_gym_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.status=old.status then return new; end if;
  end if;
  insert into studio_private.platform_gym_status_history(gym_id,status) values(new.id,new.status);
  return new;
end $$;
revoke all on function studio_private.capture_platform_gym_status() from public,anon,authenticated,service_role;
grant execute on function studio_private.capture_platform_gym_status() to session_user;
reset role;
create trigger platform_gym_status_history after insert or update of status on public.gyms
  for each row execute function studio_private.capture_platform_gym_status();
set local role studio_platform_writer;
revoke execute on function studio_private.capture_platform_gym_status() from session_user;
reset role;

set local role studio_platform_reader;
create function studio_private.platform_workspace(p_search text,p_status text,p_from date,p_to date,p_sort text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  can_provision boolean;
  can_audit boolean;
  search text:=lower(btrim(coalesce(p_search,'')));
  today date:=(statement_timestamp() at time zone 'UTC')::date;
  last_day date:=coalesce(p_to,today);
  first_day date:=coalesce(p_from,greatest(date '0001-01-01',last_day-29));
  starts timestamptz;
  stops timestamptz;
begin
  if studio_private.platform_actor('overview') is null then raise insufficient_privilege; end if;
  if char_length(search)>80 or p_page is null or p_page not between 1 and 101
    or p_status is null or p_status not in ('all','active','suspended','onboarding')
    or p_sort is null or p_sort not in ('name','newest','oldest')
    or not isfinite(first_day) or not isfinite(last_day) or first_day<date '0001-01-01'
    or last_day>today or first_day>last_day then raise invalid_parameter_value; end if;
  if last_day-first_day>365 then raise invalid_parameter_value; end if;
  starts:=first_day::timestamp at time zone 'UTC';
  stops:=least(statement_timestamp(),(last_day+1)::timestamp at time zone 'UTC');
  can_provision:=studio_private.platform_actor('provision') is not null;
  can_audit:=studio_private.platform_actor('audit') is not null;
  return (
    with directory as (
      select g.id,g.name,g.slug,g.status,g.created_at,g.updated_at,
        case when p.gym_id is null then 'established' when p.completed_at is not null then 'complete' else 'awaiting_admin' end as onboarding,
        (select count(*) from public.gym_members m where m.gym_id=g.id and m.status='active') as memberships,
        case when can_provision then (
          select jsonb_build_object('id',i.id,'email',i.email,'expires_at',i.expires_at,
            'state',case when i.expires_at<=statement_timestamp() then 'expired' else 'pending' end)
          from studio_private.platform_invitations i where i.gym_id=g.id and i.cancelled_at is null and i.accepted_at is null
        ) end as invitation
      from public.gyms g left join studio_private.platform_provisions p on p.gym_id=g.id
      where (search='' or strpos(lower(g.name),search)>0 or strpos(g.slug,search)>0)
        and (p_from is null or g.created_at>=starts) and (p_to is null or g.created_at<stops)
        and (p_status='all' or p_status='onboarding' and p.gym_id is not null and p.completed_at is null
          or p_status=g.status and (p.gym_id is null or p.completed_at is not null))
      order by case when p_sort='newest' then g.created_at end desc,
        case when p_sort='oldest' then g.created_at end asc,g.name,g.id limit 13 offset ((p_page-1)*12)
    ), stats as (
      select count(*) as total,count(*) filter(where g.status='active') as active,
        count(*) filter(where g.status='suspended' and (p.gym_id is null or p.completed_at is not null)) as suspended,
        count(*) filter(where p.gym_id is not null and p.completed_at is null) as onboarding
      from public.gyms g left join studio_private.platform_provisions p on p.gym_id=g.id
    ), registrations as (
      select (created_at at time zone 'UTC')::date as day,count(*) as total from public.gyms
      where created_at>=starts and created_at<stops group by day
    ), status_changes as (
      select (recorded_at at time zone 'UTC')::date as day,(status='active')::int-
        coalesce(lag((status='active')::int) over (partition by gym_id order by recorded_at,id),0) as change
      from studio_private.platform_gym_status_history where recorded_at<stops
    ), baseline as (
      select min(day) known_from,coalesce(sum(change) filter(where day<first_day),0) active from status_changes
    ), changes_by_day as (
      select day,sum(change) as delta from status_changes where day>=first_day group by day
    ), trend as (
      select first_day+i as day,coalesce(r.total,0) as registrations,
        case when first_day+i>=b.known_from then b.active+sum(coalesce(c.delta,0)) over(order by i) end as active
      from generate_series(0,last_day-first_day) i cross join baseline b
      left join registrations r on r.day=first_day+i left join changes_by_day c on c.day=first_day+i
    ), recent as (
      select id,name,created_at from public.gyms where created_at>=starts and created_at<stops
      order by created_at desc,id limit 5
    )
    select jsonb_build_object(
      'gyms',(select coalesce(jsonb_agg(to_jsonb(d) order by case when p_sort='newest' then d.created_at end desc,
        case when p_sort='oldest' then d.created_at end asc,d.name,d.id),'[]') from directory d),
      'stats',(select to_jsonb(s) from stats s)||jsonb_build_object(
        'memberships',(select count(*) from public.gym_members where status='active'),
        'pending',(select count(*) from studio_private.platform_invitations where accepted_at is null and cancelled_at is null
          and expires_at>statement_timestamp())),
      'period',jsonb_build_object('from',first_day,'to',last_day,'today',today,
        'registrations',(select coalesce(sum(total),0) from registrations),
        'active_at_close',(select active from trend order by day desc limit 1),
        'alerts',case when can_audit then (select count(*) from studio_private.platform_audit
          where occurred_at>=starts and occurred_at<stops and action in ('operation_denied','operator_revoked','gym_suspended')) end,
        'trend',(select jsonb_agg(to_jsonb(t) order by day) from trend t),
        'recent',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id),'[]') from recent r)),
      'activity',case when can_audit then (
        select coalesce(jsonb_agg(to_jsonb(a) order by a.occurred_at desc,a.id desc),'[]')
        from (select id,actor_id,gym_id,target_id,action,reason_code,occurred_at from studio_private.platform_audit
          where occurred_at>=starts and occurred_at<stops order by occurred_at desc,id desc limit 20) a
      ) else '[]'::jsonb end)
  );
end $$;
revoke all on function studio_private.platform_workspace(text,text,date,date,text,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.platform_workspace(text,text,date,date,text,integer) to authenticated;
reset role;
revoke create on schema studio_private from studio_platform_reader,studio_platform_writer;
revoke studio_platform_reader,studio_platform_writer from current_user;

create function public.platform_workspace(p_search text,p_status text,p_from date,p_to date,p_sort text,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.platform_workspace($1,$2,$3,$4,$5,$6)
$$;
revoke all on function public.platform_workspace(text,text,date,date,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.platform_workspace(text,text,date,date,text,integer) to authenticated;
