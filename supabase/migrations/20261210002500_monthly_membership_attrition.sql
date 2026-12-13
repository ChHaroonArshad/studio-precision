grant select(created_at) on public.membership_assignments to studio_report_reader;
grant select(id,gym_id,status,created_at) on public.members to studio_report_reader;
grant select(gym_id,member_id,archived_at) on studio_private.member_archival_events to studio_report_reader;
create policy report_member_archival on studio_private.member_archival_events for select to studio_report_reader
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));

create function studio_private.gym_membership_attrition(p_gym uuid,p_from date,p_to date,p_plan uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare zone text; today date;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return '[]'; end if;
  today:=(statement_timestamp() at time zone zone)::date;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from<date '0001-01-01' or p_to>today or p_from>p_to or p_to-p_from>365 then raise invalid_parameter_value; end if;
  return (
    with months as (
      select point::date as first_day,(point+interval '1 month')::date as next_day,
        point at time zone zone as opens,(point+interval '1 month') at time zone zone as closes
      from generate_series(date_trunc('month',p_from::timestamp),p_to::timestamp,interval '1 month') point
      where point::date>=p_from and (point+interval '1 month')::date - 1<=p_to
        and (point+interval '1 month') at time zone zone<=statement_timestamp()
    ), opening as (
      select distinct m.first_day,m.next_day,m.closes,t.member_id,a.archived_at
      from months m join public.membership_assignments t on t.gym_id=p_gym and t.starts_on<=m.first_day
        and t.ends_before>m.first_day and t.created_at<=m.opens and (p_plan is null or t.plan_id=p_plan)
      join public.members member on member.gym_id=t.gym_id and member.id=t.member_id and member.created_at<=m.opens
      left join studio_private.member_archival_events a on a.gym_id=t.gym_id and a.member_id=t.member_id
      where (a.archived_at>m.opens or (a.archived_at is null and member.status='active'))
        and coalesce((select e.resulting_state from studio_private.membership_access_events e
          where e.gym_id=p_gym and e.term_id=t.id and e.effective_at<=m.opens order by e.revision desc limit 1),'available')='available'
    ), endings as (
      select o.first_day,o.member_id,case
        when o.archived_at<o.closes then 'archived'
        else coalesce(ending.state,'expired') end as state
      from opening o left join lateral (
        select coalesce(change.resulting_state,'available') as state
        from public.membership_assignments t
        left join lateral (
          select e.resulting_state,e.effective_at from studio_private.membership_access_events e
          where e.gym_id=p_gym and e.term_id=t.id and e.effective_at<o.closes order by e.revision desc limit 1
        ) change on true
        where t.gym_id=p_gym and t.member_id=o.member_id and t.created_at<o.closes
          and t.starts_on<o.next_day and (t.ends_before>=o.next_day or
            (change.resulting_state='cancelled' and change.effective_at>=(o.first_day::timestamp at time zone zone)))
        order by case coalesce(change.resulting_state,'available')
          when 'available' then 1 when 'suspended' then 2 else 3 end
        limit 1
      ) ending on true
    ), totals as (
      select m.first_day as month,m.next_day-1 as through,count(e.member_id)::int as opening,
        count(*) filter(where e.state='available')::int as retained,
        count(*) filter(where e.state='suspended')::int as suspended,
        count(*) filter(where e.state='cancelled')::int as cancelled,
        count(*) filter(where e.state='expired')::int as expired,
        count(*) filter(where e.state='archived')::int as archived
      from months m left join endings e using(first_day) group by m.first_day,m.next_day
    )
    select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object(
      'attrition_percent',round(100.0*(t.opening-t.retained)/nullif(t.opening,0),2)
    ) order by t.month),'[]') from totals t
  );
end $$;

revoke all on function studio_private.gym_membership_attrition(uuid,date,date,uuid) from public,anon,authenticated,service_role;
grant studio_report_reader to current_user with inherit true,set true;
grant create on schema studio_private to studio_report_reader;
alter function studio_private.gym_membership_attrition(uuid,date,date,uuid) owner to studio_report_reader;
-- Both entry points keep their existing rate limit and report/export snapshot.
alter function studio_private.gym_report_slice(uuid,date,date,uuid) rename to gym_report_slice_totals;
set role studio_report_reader;
create function studio_private.gym_report_slice(p_gym uuid,p_from date,p_to date,p_plan uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report jsonb;
begin
  report:=studio_private.gym_report_slice_totals(p_gym,p_from,p_to,p_plan);
  if report->>'kind'<>'ready' then return report; end if;
  return report||jsonb_build_object('attrition',studio_private.gym_membership_attrition(
    p_gym,(report->>'from')::date,(report->>'to')::date,p_plan));
end $$;
revoke all on function studio_private.gym_report_slice(uuid,date,date,uuid) from public,anon,authenticated,service_role;
reset role;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;
