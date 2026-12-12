-- Native provider settlements retain their existing single-refund constraint.
alter table public.payment_entries drop constraint payment_entries_gym_id_reversal_of_key;
create unique index payment_provider_single_refund on public.payment_entries(gym_id,reversal_of)
  where method='online' and reversal_of is not null;
create index payment_corrections_original on public.payment_entries(gym_id,reversal_of,recorded_at desc,id)
  where reversal_of is not null;
create unique index payment_offline_correction_reference on public.payment_entries(gym_id,lower(reference))
  where method<>'online' and reversal_of is not null and reference is not null;

grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set role studio_payment_operator;

create or replace function studio_private.record_manual_payment(p_gym uuid,p_term uuid,p_request uuid,p_amount bigint,p_method text,
  p_reference text,p_memo text,p_reversal uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare term record; prior record; original record; paid numeric; remaining numeric; serial bigint; zone text; recorded timestamptz;
  reference_text text:=nullif(btrim(p_reference),''); note text:=btrim(coalesce(p_memo,''));
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('billing_write') then return 'rate_limited'; end if;
  if p_request is null or p_term is null or char_length(note)>500 or char_length(reference_text)>120 then return 'invalid'; end if;
  if p_method='external_card' and (reference_text is null or note<>'' or reference_text !~ '^[A-Za-z0-9_-]{6,80}$'
    or reference_text !~ '[A-Za-z]' or length(regexp_replace(reference_text,'[^0-9]','','g'))>=12)
    then return 'invalid_card_reference'; end if;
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
      and prior.reference is not distinct from reference_text
      and ((p_reversal is null and prior.amount_minor=p_amount and prior.method=p_method)
        or (p_reversal is not null and (p_amount is null or prior.amount_minor=p_amount)))
      then return 'unchanged'; end if;
    return 'request_conflict';
  end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'settings_required'; end if;
  if p_reversal is null then
    if p_amount is null or p_amount not between 1 and 999999999999 or p_method is null or p_method not in ('cash','bank_transfer','external_card')
      or (p_method='bank_transfer' and reference_text is null) then return 'invalid'; end if;
    if p_method='external_card' and exists(select from public.payment_entries where gym_id=p_gym
      and method='external_card' and reversal_of is null and lower(reference)=lower(reference_text)) then return 'duplicate_reference'; end if;
    select coalesce(sum(case when reversal_of is null then amount_minor else -amount_minor end),0) into paid
      from public.payment_entries where gym_id=p_gym and obligation_id=p_term;
    if p_amount>term.price_minor-paid then return 'overpayment'; end if;
  else
    if (p_amount is not null and p_amount not between 1 and 999999999999) or p_method is not null or note=''
      or (reference_text is not null and (reference_text !~ '^[A-Za-z0-9_-]{6,80}$' or reference_text !~ '[A-Za-z]'
        or length(regexp_replace(reference_text,'[^0-9]','','g'))>=12)) then return 'invalid'; end if;
    select amount_minor,method into original from public.payment_entries
      where gym_id=p_gym and obligation_id=p_term and id=p_reversal and reversal_of is null;
    if not found then return 'not_found'; end if;
    if original.method='online' then raise insufficient_privilege; end if;
    select original.amount_minor-coalesce(sum(amount_minor),0) into remaining
      from public.payment_entries where gym_id=p_gym and reversal_of=p_reversal;
    if remaining<=0 then return 'already_reversed'; end if;
    if p_amount>remaining then return 'excess_correction'; end if;
    if reference_text is not null and exists(select from public.payment_entries where gym_id=p_gym and method<>'online'
      and reversal_of is not null and lower(reference)=lower(reference_text)) then return 'duplicate_reference'; end if;
    p_amount:=coalesce(p_amount,remaining::bigint);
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

create or replace function studio_private.admin_payment_history(
  p_gym uuid,p_search text,p_from date,p_to date,p_method text,p_status text,p_sort text,p_offset integer
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare needle text:=lower(left(btrim(coalesce(p_search,'')),120));
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if (p_from is not null and (not isfinite(p_from) or p_from<date '0001-01-01'))
    or (p_to is not null and (not isfinite(p_to) or p_to>date '9999-12-31'))
    or (p_from is not null and p_to is not null and p_from>p_to)
    or p_method is null or p_method not in ('all','cash','bank_transfer','online','external_card')
    or p_status is null or p_status not in ('all','recorded','reversed','partially_reversed','reversal')
    or p_sort is null or p_sort not in ('newest','oldest')
    or p_offset is null or p_offset not between 0 and 1200 then raise invalid_parameter_value; end if;

  return jsonb_build_object('obligations','[]'::jsonb,'entries',(
    select coalesce(jsonb_agg(to_jsonb(q) - 'recorded_at' order by
      case when p_sort='oldest' then q.recorded_at end asc,
      case when p_sort='newest' then q.recorded_at end desc,q.id),'[]') from (
      select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
        e.recorded_on,e.recorded_at,a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,
        (case when e.reversal_of is not null then 'reversal'
      when r.total>=e.amount_minor then 'reversed' when r.total>0 then 'partially_reversed' else 'recorded' end) as status
      from public.payment_entries e join public.membership_assignments a
        on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
      join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id)
      left join lateral(select coalesce(sum(credit.amount_minor),0) as total
        from public.payment_entries credit where
          (credit.gym_id,credit.member_id,credit.obligation_id,credit.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id)) r on true
      where e.gym_id=p_gym and (p_from is null or e.recorded_on>=p_from) and (p_to is null or e.recorded_on<=p_to)
        and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
        and (p_method='all' or e.method=p_method)
        and (p_status='all' or p_status=(case when e.reversal_of is not null then 'reversal'
      when r.total>=e.amount_minor then 'reversed' when r.total>0 then 'partially_reversed' else 'recorded' end))
      order by case when p_sort='oldest' then e.recorded_at end asc,
        case when p_sort='newest' then e.recorded_at end desc,e.id limit 13 offset p_offset
    ) q));
end $$;

create or replace function studio_private.payment_receipt(p_gym uuid,p_entry uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin'); receipt jsonb;
begin
  if not (admin or studio_private.has_active_gym_access(p_gym,'member')) then raise insufficient_privilege; end if;
  select to_jsonb(row) into receipt from (
    select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,e.recorded_on,
      a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,e.recorded_at,e.timezone,e.issuer_name,e.issuer_premises,
      case when admin then e.memo end as memo,
      case when e.method='online' then 'Online payment service'
        when admin then coalesce(e.recorder_name,'Gym staff (name unavailable)')
        else 'Gym staff' end as recorder_label,
      (case when e.reversal_of is not null then 'reversal'
      when r.total>=e.amount_minor then 'reversed' when r.total>0 then 'partially_reversed' else 'recorded' end) as status,
      r.total::text as reversed_minor,
      case when e.reversal_of is null and r.total>=e.amount_minor then (
        select x.id from public.payment_entries x where x.gym_id=e.gym_id and x.reversal_of=e.id
        order by x.recorded_at desc,x.id limit 1
      ) end as reversed_by,
      (select coalesce(jsonb_agg(to_jsonb(c) order by c.recorded_on desc,c.id),'[]') from (
        select x.id,x.amount_minor::text as amount_minor,x.recorded_on,x.reference
        from public.payment_entries x where x.gym_id=e.gym_id and x.reversal_of=e.id
        order by x.recorded_at desc,x.id limit 12
      ) c) as corrections
    from public.payment_entries e join public.membership_assignments a on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
    join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id)
      left join lateral(select coalesce(sum(credit.amount_minor),0) as total
        from public.payment_entries credit where
          (credit.gym_id,credit.member_id,credit.obligation_id,credit.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id)) r on true
    where e.gym_id=p_gym and e.id=p_entry
  ) row;
  if not found then raise insufficient_privilege; end if;
  return receipt;
end $$;

create or replace function studio_private.admin_member_finance(p_gym uuid,p_member uuid,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or p_member is null then raise invalid_parameter_value; end if;
  if not exists(select from public.members where gym_id=p_gym and id=p_member) then return null; end if;
  return jsonb_build_object(
    'balances',(select coalesce(jsonb_agg(to_jsonb(q) order by q.currency,q.digits),'[]'::jsonb) from (
      select b.currency,b.digits,sum(b.billed)::text as billed,sum(b.paid)::text as paid,sum(b.outstanding)::text as outstanding
      from studio_private.recognized_term_totals(p_gym,p_member,null) b group by b.currency,b.digits
    ) q),
    'entries',(select coalesce(jsonb_agg(to_jsonb(q) order by q.recorded_at desc,q.id),'[]'::jsonb) from (
      select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
        e.recorded_on,e.recorded_at,e.timezone,t.plan_name,t.currency,t.currency_minor_digits,
        (case when e.reversal_of is not null then 'reversal'
      when r.total>=e.amount_minor then 'reversed' when r.total>0 then 'partially_reversed' else 'recorded' end) as status,
      r.total::text as reversed_minor,
      case when e.reversal_of is null and r.total>=e.amount_minor then (
        select x.id from public.payment_entries x where x.gym_id=e.gym_id and x.reversal_of=e.id
        order by x.recorded_at desc,x.id limit 1
      ) end as reversed_by
      from public.payment_entries e join public.membership_assignments t
        on (t.gym_id,t.member_id,t.id)=(e.gym_id,e.member_id,e.obligation_id)
      left join lateral(select coalesce(sum(credit.amount_minor),0) as total
        from public.payment_entries credit where
          (credit.gym_id,credit.member_id,credit.obligation_id,credit.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id)) r on true
      where e.gym_id=p_gym and e.member_id=p_member
      order by e.recorded_at desc,e.id offset ((p_page-1)*12) limit 13
    ) q)
  );
end $$;

create or replace function studio_private.admin_term_allocations(p_gym uuid,p_term uuid,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 then raise invalid_parameter_value; end if;
  if not exists(select from public.membership_assignments t where (t.gym_id,t.id)=(p_gym,p_term)) then return null; end if;
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.recorded_at desc,q.id),'[]'::jsonb) from (
    select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
      e.recorded_on,e.recorded_at,e.timezone,t.plan_name,t.currency,t.currency_minor_digits,
      (case when e.reversal_of is not null then 'reversal'
      when r.total>=e.amount_minor then 'reversed' when r.total>0 then 'partially_reversed' else 'recorded' end) as status,
      r.total::text as reversed_minor,
      case when e.reversal_of is null and r.total>=e.amount_minor then (
        select x.id from public.payment_entries x where x.gym_id=e.gym_id and x.reversal_of=e.id
        order by x.recorded_at desc,x.id limit 1
      ) end as reversed_by
    from public.membership_assignments t join public.payment_entries e
      on (e.gym_id,e.member_id,e.obligation_id)=(t.gym_id,t.member_id,t.id)
      left join lateral(select coalesce(sum(credit.amount_minor),0) as total
        from public.payment_entries credit where
          (credit.gym_id,credit.member_id,credit.obligation_id,credit.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id)) r on true
    where (t.gym_id,t.id)=(p_gym,p_term)
    order by e.recorded_at desc,e.id offset ((p_page-1)*12) limit 13
  ) q);
end $$;

reset role;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;
