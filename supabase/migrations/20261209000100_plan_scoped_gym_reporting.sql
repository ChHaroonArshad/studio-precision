-- Shared, historical report scope for the dashboard, report screen and CSV.
grant select (created_at) on public.members to studio_report_reader;
grant studio_report_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_report_reader;
set local role studio_report_reader;
create function studio_private.gym_report_slice(p_gym uuid,p_from date,p_to date,p_plan uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare zone text; today date; first_day date; last_day date; starts timestamptz; stops timestamptz; grain integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return jsonb_build_object('kind','unconfigured'); end if;
  if p_plan is not null and not exists(select from public.membership_plans where gym_id=p_gym and id=p_plan) then
    return '{"kind":"plan_unavailable"}';
  end if;
  today:=(statement_timestamp() at time zone zone)::date;
  last_day:=coalesce(p_to,today);
  first_day:=coalesce(p_from,greatest(date '0001-01-01',last_day-29));
  if not isfinite(first_day) or not isfinite(last_day)
    or first_day<date '0001-01-01' or last_day>today or first_day>last_day or last_day-first_day>365
    then raise exception using errcode='22023',message='Invalid report period'; end if;
  starts:=first_day::timestamp at time zone zone;
  stops:=least(statement_timestamp(),(last_day+1)::timestamp at time zone zone);
  grain:=case when last_day-first_day<31 then 1 else 7 end;

  return (
    with terms as materialized (
      select id,member_id,previous_id,plan_id,plan_name,starts_on,ends_before,price_minor,currency,currency_minor_digits
      from public.membership_assignments where gym_id=p_gym and (p_plan is null or plan_id=p_plan)
    ), term_state as (
      select distinct on (member_id) member_id,plan_id,plan_name,case when starts_on>last_day then 'upcoming'
        when ends_before<=last_day then 'expired' else 'active' end as state
      from terms order by member_id,case when starts_on<=last_day and ends_before>last_day then 1 when starts_on>last_day then 2 else 3 end,
        case when starts_on>last_day then starts_on end,starts_on desc,id
    ), plan_names as (
      select plan_id,plan_name,count(*)::int as members from term_state where state='active' group by plan_id,plan_name
    ), plans as (
      select plan_name,sum(members)::int as members from plan_names group by plan_name
    ), visits as (
      select a.attendance_date as day,count(*)::int as total from public.attendance a
      where a.gym_id=p_gym and a.attendance_date between first_day and last_day
        and (p_plan is null or exists(select from terms t where t.member_id=a.member_id
          and t.starts_on<=a.attendance_date and t.ends_before>a.attendance_date)) group by day
    ), registrations as (
      select (m.created_at at time zone zone)::date as day,count(*)::int as total from public.members m
      where m.gym_id=p_gym and p_plan is null and m.created_at>=starts and m.created_at<stops group by day
    ), sales as (
      select count(*) as total from studio_private.billing_obligations o join terms t on (t.member_id,t.id)=(o.member_id,o.term_id)
      where o.gym_id=p_gym and o.recognized_on between first_day and last_day
    ), scoped_ledger as materialized (
      select e.method,e.reversal_of,e.amount_minor,e.recorded_on,t.currency,t.currency_minor_digits,
        case when e.reversal_of is null then e.amount_minor else -e.amount_minor end as delta
      from public.payment_entries e join terms t on t.id=e.obligation_id
      where e.gym_id=p_gym and e.recorded_on between first_day and last_day
    ), method_totals as (
      select currency,currency_minor_digits as digits,method,sum(delta)::text as net,
        coalesce(sum(amount_minor) filter(where reversal_of is null),0)::text as gross,
        coalesce(sum(amount_minor) filter(where reversal_of is not null),0)::text as reversed
      from scoped_ledger group by currency,currency_minor_digits,method
    ), monthly as (
      select date_trunc('month',recorded_on::timestamp)::date as month,currency,currency_minor_digits as digits,sum(delta)::text as net
      from scoped_ledger group by 1,2,3
    ), scheduled_workouts as (
      select count(*)::int as total from public.workout_assignments where gym_id=p_gym and scheduled_on between first_day and last_day
    ), workout_completions as (
      select (completed_at at time zone timezone)::date as day,count(*)::int as total from public.workout_assignments
      where gym_id=p_gym and completed_at is not null
        and (completed_at at time zone timezone)::date between first_day and last_day group by day
    ), trainers as (
      select count(*) filter(where assigned_at<stops and (ended_at is null or ended_at>=stops))::int as active,
        count(distinct trainer_id) filter(where assigned_at<stops and (ended_at is null or ended_at>=stops))::int as coaches,
        count(*) filter(where assigned_at>=starts and assigned_at<stops)::int as started,
        count(*) filter(where ended_at>=starts and ended_at<stops)::int as ended
      from public.trainer_assignments where gym_id=p_gym and assigned_at<stops and (ended_at is null or ended_at>=starts)
    ), session_scope as (
      select id,capacity,ends_at,cancelled_at,least(statement_timestamp(),(last_day+1)::timestamp at time zone timezone) as cutoff
      from public.class_sessions where gym_id=p_gym and (starts_at at time zone timezone)::date between first_day and last_day
    ), sessions as (
      select id,capacity,cutoff,cancelled_at<cutoff as cancelled,
        (cancelled_at is null or cancelled_at>=cutoff) and ends_at<=cutoff as completed from session_scope
    ), booking_stats as (
      select count(*)::int as bookings,count(*) filter(where b.cancelled_at<s.cutoff)::int as member_cancelled,
        count(*) filter(where s.cancelled and (b.cancelled_at is null or b.cancelled_at>=s.cutoff))::int as class_cancelled_seats,
        count(*) filter(where s.completed and (b.cancelled_at is null or b.cancelled_at>=s.cutoff))::int as occupied
      from sessions s join public.class_bookings b on b.gym_id=p_gym and b.session_id=s.id and b.booked_at<s.cutoff
    ), class_stats as (
      select count(*)::int as sessions,count(*) filter(where cancelled)::int as class_cancelled,
        count(*) filter(where completed)::int as completed,coalesce(sum(capacity) filter(where completed),0)::int as capacity
      from sessions
    ), paid_to_date as (
      select obligation_id,sum(case when reversal_of is null then amount_minor else -amount_minor end) as net
      from public.payment_entries where gym_id=p_gym and recorded_on<=last_day group by obligation_id
    ), obligation_totals as (
      select t.currency,t.currency_minor_digits,sum(t.price_minor) as billed,sum(t.price_minor-coalesce(p.net,0)) as outstanding,
        count(*)::int as terms,count(*) filter(where coalesce(p.net,0)>0 and p.net<t.price_minor)::int as partial,
        count(*) filter(where coalesce(p.net,0)=t.price_minor)::int as settled
      from terms t left join paid_to_date p on p.obligation_id=t.id where t.starts_on<=last_day
        and exists(select 1 from studio_private.billing_obligations o
          where (o.gym_id,o.member_id,o.term_id)=(p_gym,t.member_id,t.id) and o.recognized_on<=last_day)
      group by t.currency,t.currency_minor_digits
    ), collection_totals as (
      select e.currency,e.currency_minor_digits,coalesce(sum(e.amount_minor) filter(where e.reversal_of is null),0) as gross,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is not null),0) as reversed,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is null and e.method='cash'),0) as cash,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is null and e.method='bank_transfer'),0) as bank,
        count(*) filter(where e.reversal_of is not null)::int as reversal_count
      from scoped_ledger e group by e.currency,e.currency_minor_digits
    ), money as (
      select coalesce(c.currency,b.currency) as currency,coalesce(c.currency_minor_digits,b.currency_minor_digits) as digits,
        coalesce(c.gross,0)::text as gross,coalesce(c.reversed,0)::text as reversed,(coalesce(c.gross,0)-coalesce(c.reversed,0))::text as net,
        coalesce(c.cash,0)::text as cash,coalesce(c.bank,0)::text as bank,coalesce(c.reversal_count,0) as reversal_count,
        coalesce(b.billed,0)::text as billed,coalesce(b.outstanding,0)::text as outstanding,
        coalesce(b.terms,0) as terms,coalesce(b.partial,0) as partial,coalesce(b.settled,0) as settled
      from collection_totals c full join obligation_totals b using (currency,currency_minor_digits)
    ), event_counts as (
      select day,total as attendance,0 as completions,0 as registrations from visits
      union all select day,0,total,0 from workout_completions where p_plan is null
      union all select day,0,0,total from registrations
    ), aggregate_days as (
      select (day-first_day)/grain as bucket,sum(attendance)::int as attendance,sum(completions)::int as completions,sum(registrations)::int as registrations
      from event_counts group by bucket
    ), trend as (
      select first_day+i*grain as day, least(last_day,first_day+(i+1)*grain-1) as through,
        coalesce(a.attendance,0) as attendance,coalesce(a.completions,0) as completions,coalesce(a.registrations,0) as registrations
      from generate_series(0,(last_day-first_day)/grain) i left join aggregate_days a on a.bucket=i
    )
    select jsonb_build_object(
      'kind','ready','timezone',zone,'today',today,'from',first_day,'to',last_day,'grain',grain,
      'plan',p_plan,
      'plan_options',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]') from (
        select id,name from public.membership_plans where gym_id=p_gym order by (id=p_plan) desc nulls last,name,id limit 200
      ) p),
      'registrations',case when p_plan is null then (select coalesce(sum(total),0) from registrations) end,
      'sold',(select total from sales),
      'methods',(select coalesce(jsonb_agg(to_jsonb(m) order by currency,digits,method),'[]') from method_totals m),
      'monthly',(select coalesce(jsonb_agg(to_jsonb(m) order by month,currency,digits),'[]') from monthly m),
      'membership',(select jsonb_build_object('active',count(*) filter(where state='active'),
        'expired',count(*) filter(where state='expired'),'upcoming',count(*) filter(where state='upcoming'),
        'renewals',(select count(*) from terms where previous_id is not null and starts_on between first_day and last_day)) from term_state),
      'plans',(select coalesce(jsonb_agg(to_jsonb(p) order by members desc,plan_name),'[]') from plans p),
      'attendance',(select coalesce(sum(total),0) from visits),
      'workouts',jsonb_build_object('scheduled',(select total from scheduled_workouts),'completed',(select coalesce(sum(total),0) from workout_completions)),
      'trainers',(select to_jsonb(t) from trainers t),
      'classes',(select to_jsonb(c)||to_jsonb(b) from class_stats c cross join booking_stats b),
      'money',(select coalesce(jsonb_agg(to_jsonb(m) order by currency,digits),'[]') from money m),
      'trend',(select jsonb_agg(to_jsonb(t) order by day) from trend t))
  );
end
$$;

revoke all on function studio_private.gym_report_slice(uuid,date,date,uuid) from public,anon,authenticated,service_role;
create or replace function studio_private.gym_report_aggregate(p_gym uuid,p_from date,p_to date)
returns jsonb language sql stable security definer set search_path='' as $$
  select studio_private.gym_report_slice($1,$2,$3,null)
$$;

create function studio_private.gym_report_plan(p_gym uuid,p_from date,p_to date,p_plan uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_plan is null then raise invalid_parameter_value; end if;
  if not studio_private.consume_operation_budget('report') then return '{"kind":"limited"}'; end if;
  return studio_private.gym_report_slice(p_gym,p_from,p_to,p_plan);
end $$;
revoke all on function studio_private.gym_report_plan(uuid,date,date,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.gym_report_plan(uuid,date,date,uuid) to authenticated;
reset role;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;

create function public.gym_report_plan(p_gym uuid,p_from date,p_to date,p_plan uuid)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select studio_private.gym_report_plan($1,$2,$3,$4)
$$;
revoke all on function public.gym_report_plan(uuid,date,date,uuid) from public,anon,authenticated,service_role;
grant execute on function public.gym_report_plan(uuid,date,date,uuid) to authenticated;
