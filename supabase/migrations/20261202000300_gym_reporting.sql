-- Keep calendar filters on the date captured by each operational feature.
create index gym_report_workout_completed on public.workout_assignments
  (gym_id,((completed_at at time zone timezone)::date)) where completed_at is not null;
create index gym_report_class_day on public.class_sessions (gym_id,((starts_at at time zone timezone)::date));
create index gym_report_trainer_ended on public.trainer_assignments (gym_id,ended_at) where ended_at is not null;

create role studio_report_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_report_reader to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_report_reader;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_report_reader;
revoke studio_tenant_policy_reader from current_user;

grant select (gym_id,timezone) on public.gym_settings to studio_report_reader;
grant select (gym_id,id,member_id,previous_id,plan_id,plan_name,starts_on,ends_before,price_minor,currency,currency_minor_digits)
  on public.membership_assignments to studio_report_reader;
grant select (gym_id,attendance_date) on public.attendance to studio_report_reader;
grant select (gym_id,trainer_id,assigned_at,ended_at) on public.trainer_assignments to studio_report_reader;
grant select (gym_id,scheduled_on,completed_at,timezone) on public.workout_assignments to studio_report_reader;
grant select (gym_id,id,starts_at,ends_at,timezone,capacity,cancelled_at) on public.class_sessions to studio_report_reader;
grant select (gym_id,session_id,booked_at,cancelled_at) on public.class_bookings to studio_report_reader;
grant select (gym_id,obligation_id,recorded_on,method,amount_minor,reversal_of) on public.payment_entries to studio_report_reader;

create policy report_settings on public.gym_settings for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_terms on public.membership_assignments for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_attendance on public.attendance for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_trainers on public.trainer_assignments for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_workouts on public.workout_assignments for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_classes on public.class_sessions for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_bookings on public.class_bookings for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy report_ledger on public.payment_entries for select to studio_report_reader using (studio_private.has_active_gym_access(gym_id,'gym_admin'));

create function studio_private.gym_report(p_gym uuid,p_from date,p_to date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare zone text; today date; first_day date; last_day date; starts timestamptz; stops timestamptz; grain integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return jsonb_build_object('kind','unconfigured'); end if;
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
      from public.membership_assignments where gym_id=p_gym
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
      select attendance_date as day,count(*)::int as total from public.attendance
      where gym_id=p_gym and attendance_date between first_day and last_day group by day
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
      from terms t left join paid_to_date p on p.obligation_id=t.id where t.starts_on<=last_day group by t.currency,t.currency_minor_digits
    ), collection_totals as (
      select t.currency,t.currency_minor_digits,coalesce(sum(e.amount_minor) filter(where e.reversal_of is null),0) as gross,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is not null),0) as reversed,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is null and e.method='cash'),0) as cash,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is null and e.method='bank_transfer'),0) as bank,
        count(*) filter(where e.reversal_of is not null)::int as reversal_count
      from public.payment_entries e join terms t on t.id=e.obligation_id
      where e.gym_id=p_gym and e.recorded_on between first_day and last_day group by t.currency,t.currency_minor_digits
    ), money as (
      select coalesce(c.currency,b.currency) as currency,coalesce(c.currency_minor_digits,b.currency_minor_digits) as digits,
        coalesce(c.gross,0)::text as gross,coalesce(c.reversed,0)::text as reversed,(coalesce(c.gross,0)-coalesce(c.reversed,0))::text as net,
        coalesce(c.cash,0)::text as cash,coalesce(c.bank,0)::text as bank,coalesce(c.reversal_count,0) as reversal_count,
        coalesce(b.billed,0)::text as billed,coalesce(b.outstanding,0)::text as outstanding,
        coalesce(b.terms,0) as terms,coalesce(b.partial,0) as partial,coalesce(b.settled,0) as settled
      from collection_totals c full join obligation_totals b using (currency,currency_minor_digits)
    ), event_counts as (
      select day,total as attendance,0 as completions from visits
      union all select day,0,total from workout_completions
    ), aggregate_days as (
      select (day-first_day)/grain as bucket,sum(attendance)::int as attendance,sum(completions)::int as completions
      from event_counts group by bucket
    ), trend as (
      select first_day+i*grain as day, least(last_day,first_day+(i+1)*grain-1) as through,
        coalesce(a.attendance,0) as attendance,coalesce(a.completions,0) as completions
      from generate_series(0,(last_day-first_day)/grain) i left join aggregate_days a on a.bucket=i
    )
    select jsonb_build_object(
      'kind','ready','timezone',zone,'today',today,'from',first_day,'to',last_day,'grain',grain,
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

grant create on schema studio_private to studio_report_reader;
revoke all on function studio_private.gym_report(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function studio_private.gym_report(uuid,date,date) to authenticated;
alter function studio_private.gym_report(uuid,date,date) owner to studio_report_reader;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;

do $$ begin
  if not has_schema_privilege('studio_report_reader','studio_private','USAGE')
    or not has_schema_privilege('studio_report_reader','public','USAGE')
    or has_schema_privilege('studio_report_reader','studio_private','CREATE')
    or has_schema_privilege('studio_report_reader','public','CREATE')
    or not has_function_privilege('studio_report_reader','studio_private.has_active_gym_access(uuid,text)','EXECUTE')
  then raise insufficient_privilege; end if;
end $$;

create function public.gym_report(p_gym uuid,p_from date default null,p_to date default null) returns jsonb
language sql stable security invoker set search_path='' as $$
  select studio_private.gym_report($1,$2,$3)
$$;
revoke all on function public.gym_report(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.gym_report(uuid,date,date) to authenticated;
