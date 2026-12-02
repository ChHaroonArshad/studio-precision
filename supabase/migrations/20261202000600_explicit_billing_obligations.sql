-- A saved membership term is history. Creating an obligation is a separately
-- authorized financial decision, except when preserving an already recorded ledger.
create table studio_private.billing_obligations (
  gym_id uuid not null,
  member_id uuid not null,
  term_id uuid not null,
  recognized_on date not null,
  recognized_by uuid,
  source text not null check (source in ('admin_confirmation','existing_ledger')),
  primary key(gym_id,member_id,term_id),
  constraint billing_obligation_actor check ((recognized_by is null)=(source='existing_ledger')),
  foreign key(gym_id,member_id,term_id) references public.membership_assignments(gym_id,member_id,id) on delete restrict,
  foreign key(gym_id,recognized_by) references public.gym_members(gym_id,user_id) on delete restrict
);
alter table studio_private.billing_obligations enable row level security;
revoke all on studio_private.billing_obligations from public,anon,authenticated,service_role;

-- No payment, term, receipt, or amount is invented or updated. A reversal
-- still counts as evidence of an obligation with existing financial history.
insert into studio_private.billing_obligations(gym_id,member_id,term_id,recognized_on,source)
  select gym_id,member_id,obligation_id,min(recorded_on),'existing_ledger'
  from public.payment_entries group by gym_id,member_id,obligation_id;
alter table public.payment_entries add constraint payment_entries_confirmed_obligation_fk
  foreign key(gym_id,member_id,obligation_id) references studio_private.billing_obligations(gym_id,member_id,term_id) on delete restrict;

grant studio_payment_operator, studio_report_reader to current_user with inherit true,set true;
grant select(gym_id,member_id,term_id),insert(gym_id,member_id,term_id,recognized_on,recognized_by,source)
  on studio_private.billing_obligations to studio_payment_operator;
grant select(gym_id,member_id,term_id,recognized_on) on studio_private.billing_obligations to studio_report_reader;
create policy billing_obligation_read on studio_private.billing_obligations for select to studio_payment_operator using (
  studio_private.has_active_gym_access(gym_id,'gym_admin') or exists(select 1 from public.members m
    where (m.gym_id,m.id)=(billing_obligations.gym_id,billing_obligations.member_id) and m.status='active'
      and m.user_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(m.gym_id,'member'))
);
create policy billing_obligation_report on studio_private.billing_obligations for select to studio_report_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy billing_obligation_confirm on studio_private.billing_obligations for insert to studio_payment_operator with check (
  studio_private.has_active_gym_access(gym_id,'gym_admin') and source='admin_confirmation'
    and recognized_by=(select studio_private.request_user_id())
);

create function studio_private.recognize_billing_obligation(p_gym uuid,p_term uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare target_member uuid; zone text;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  select member_id into target_member from public.membership_assignments where gym_id=p_gym and id=p_term;
  if not found then return 'not_found'; end if;
  if exists(select 1 from studio_private.billing_obligations where (gym_id,member_id,term_id)=(p_gym,target_member,p_term))
    then return 'already_recognized'; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'settings_required'; end if;
  insert into studio_private.billing_obligations(gym_id,member_id,term_id,recognized_on,recognized_by,source)
    values(p_gym,target_member,p_term,(clock_timestamp() at time zone zone)::date,studio_private.request_user_id(),'admin_confirmation')
    on conflict(gym_id,member_id,term_id) do nothing;
  return case when found then 'recognized' else 'already_recognized' end;
end
$$;
revoke all on function studio_private.recognize_billing_obligation(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.recognize_billing_obligation(uuid,uuid) to authenticated;
grant create on schema studio_private to studio_payment_operator;
alter function studio_private.recognize_billing_obligation(uuid,uuid) owner to studio_payment_operator;
revoke create on schema studio_private from studio_payment_operator;

create function public.recognize_billing_obligation(p_gym uuid,p_term uuid) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.recognize_billing_obligation($1,$2)
$$;
revoke all on function public.recognize_billing_obligation(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.recognize_billing_obligation(uuid,uuid) to authenticated;

create or replace function studio_private.record_manual_payment(p_gym uuid,p_term uuid,p_request uuid,p_amount bigint,p_method text,
  p_reference text,p_memo text,p_reversal uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare term record; prior record; original record; paid numeric; serial bigint; zone text; recorded timestamptz;
  reference_text text:=nullif(btrim(p_reference),''); note text:=btrim(coalesce(p_memo,''));
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_request is null or p_term is null or char_length(note)>500 or char_length(reference_text)>120 then return 'invalid'; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  select member_id,price_minor into term from public.membership_assignments where gym_id=p_gym and id=p_term;
  if not found then return 'not_found'; end if;
  if not exists(select 1 from studio_private.billing_obligations where (gym_id,member_id,term_id)=(p_gym,term.member_id,p_term))
    then return 'recognition_required'; end if;
  select obligation_id,amount_minor,method,reference,memo,reversal_of into prior
    from public.payment_entries where gym_id=p_gym and request_id=p_request;
  if found then
    if prior.obligation_id=p_term and prior.reversal_of is not distinct from p_reversal and prior.memo=note
      and (p_reversal is not null or (prior.amount_minor=p_amount and prior.method=p_method and prior.reference is not distinct from reference_text))
      then return 'unchanged'; end if;
    return 'request_conflict';
  end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'settings_required'; end if;
  if p_reversal is null then
    if p_amount is null or p_amount not between 1 and 999999999999 or p_method is null or p_method not in ('cash','bank_transfer')
      or (p_method='bank_transfer' and reference_text is null) then return 'invalid'; end if;
    select coalesce(sum(case when reversal_of is null then amount_minor else -amount_minor end),0) into paid
      from public.payment_entries where gym_id=p_gym and obligation_id=p_term;
    if p_amount>term.price_minor-paid then return 'overpayment'; end if;
  else
    if p_amount is not null or p_method is not null or reference_text is not null or note='' then return 'invalid'; end if;
    select amount_minor,method into original from public.payment_entries
      where gym_id=p_gym and obligation_id=p_term and id=p_reversal and reversal_of is null;
    if not found then return 'not_found'; end if;
    if exists(select 1 from public.payment_entries where gym_id=p_gym and reversal_of=p_reversal) then return 'already_reversed'; end if;
    p_amount:=original.amount_minor;
    p_method:=original.method;
  end if;
  select coalesce(max(receipt_number),0)+1 into serial from public.payment_entries where gym_id=p_gym;
  recorded:=clock_timestamp();
  insert into public.payment_entries(gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,
    reference,memo,reversal_of,recorded_by,recorded_at,recorded_on,timezone)
  values(p_gym,term.member_id,p_term,p_request,serial,p_amount,p_method,reference_text,note,p_reversal,studio_private.request_user_id(),
    recorded,(recorded at time zone zone)::date,zone);
  return case when p_reversal is null then 'recorded' else 'reversed' end;
end
$$;

create or replace function studio_private.billing_workspace(p_gym uuid,p_view text,p_search text,p_from date,p_to date,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin');
  customer boolean:=studio_private.has_active_gym_access(p_gym,'member');
  needle text:=lower(left(btrim(coalesce(p_search,'')),120));
begin
  if not (admin or customer) then raise insufficient_privilege; end if;
  if p_view is null or p_view not in ('balances','ledger','unbilled') then raise invalid_parameter_value; end if;
  if p_view='unbilled' and not admin then raise insufficient_privilege; end if;
  if p_view='ledger' then
    return jsonb_build_object('obligations','[]'::jsonb,'entries',(select coalesce(jsonb_agg(to_jsonb(row)),'[]') from (
      select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,e.recorded_on,
        a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number
      from public.payment_entries e join public.membership_assignments a on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
      join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id)
      where e.gym_id=p_gym and (p_from is null or e.recorded_on>=p_from) and (p_to is null or e.recorded_on<=p_to)
        and (not admin or needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
      order by e.recorded_at desc,e.id limit 13 offset greatest(0,least(coalesce(p_offset,0),1200))) row));
  end if;
  return jsonb_build_object('entries','[]'::jsonb,'obligations',(select coalesce(jsonb_agg(to_jsonb(row)),'[]') from (
    select a.id,a.plan_name,a.starts_on,a.ends_before,a.price_minor::text,a.currency,a.currency_minor_digits,m.full_name,m.member_number,
      paid.amount::text as paid_minor,(a.price_minor-paid.amount)::text as outstanding_minor
    from public.membership_assignments a join public.members m on (m.gym_id,m.id)=(a.gym_id,a.member_id)
    cross join lateral (select coalesce(sum(case when e.reversal_of is null then e.amount_minor else -e.amount_minor end),0) as amount
      from public.payment_entries e where e.gym_id=a.gym_id and e.obligation_id=a.id) paid
    where a.gym_id=p_gym and ((p_view<>'unbilled')=exists(select 1 from studio_private.billing_obligations o
      where (o.gym_id,o.member_id,o.term_id)=(a.gym_id,a.member_id,a.id)))
      and (p_from is null or a.starts_on>=p_from) and (p_to is null or a.starts_on<=p_to)
      and (not admin or needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
    order by a.starts_on desc,a.id limit 13 offset greatest(0,least(coalesce(p_offset,0),1200))) row));
end
$$;

create or replace function studio_private.gym_report(p_gym uuid,p_from date,p_to date) returns jsonb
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
      from terms t left join paid_to_date p on p.obligation_id=t.id where t.starts_on<=last_day
        and exists(select 1 from studio_private.billing_obligations o
          where (o.gym_id,o.member_id,o.term_id)=(p_gym,t.member_id,t.id) and o.recognized_on<=last_day)
      group by t.currency,t.currency_minor_digits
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

revoke studio_payment_operator, studio_report_reader from current_user;
