alter table public.payment_entries drop constraint payment_entries_method_check;
alter table public.payment_entries add constraint payment_entries_method_check
  check(method in ('cash','bank_transfer','online','external_card'));

-- External card values are receipt references. Corrections remain separate, append-only ledger entries.
alter table public.payment_entries add constraint external_card_reference_required check(
  method<>'external_card' or reversal_of is not null or (
    reference is not null and reference ~ '^[A-Za-z0-9_-]{6,80}$' and reference ~ '[A-Za-z]'
    and length(regexp_replace(reference,'[^0-9]','','g'))<12 and memo=''
  )
);
create unique index gym_external_card_reference on public.payment_entries(gym_id,lower(reference))
  where method='external_card' and reversal_of is null;

grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set role studio_payment_operator;

create or replace function studio_private.record_manual_payment(p_gym uuid,p_term uuid,p_request uuid,p_amount bigint,p_method text,
  p_reference text,p_memo text,p_reversal uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare term record; prior record; original record; paid numeric; serial bigint; zone text; recorded timestamptz;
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
      and (p_reversal is not null or (prior.amount_minor=p_amount and prior.method=p_method and prior.reference is not distinct from reference_text))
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
    or p_status is null or p_status not in ('all','recorded','reversed','reversal')
    or p_sort is null or p_sort not in ('newest','oldest')
    or p_offset is null or p_offset not between 0 and 1200 then raise invalid_parameter_value; end if;

  return jsonb_build_object('obligations','[]'::jsonb,'entries',(
    select coalesce(jsonb_agg(to_jsonb(q) - 'recorded_at' order by
      case when p_sort='oldest' then q.recorded_at end asc,
      case when p_sort='newest' then q.recorded_at end desc,q.id),'[]') from (
      select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
        e.recorded_on,e.recorded_at,a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,
        case when e.reversal_of is not null then 'reversal' when r.id is not null then 'reversed' else 'recorded' end as status
      from public.payment_entries e join public.membership_assignments a
        on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
      join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id)
      left join public.payment_entries r on (r.gym_id,r.member_id,r.obligation_id,r.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id)
      where e.gym_id=p_gym and (p_from is null or e.recorded_on>=p_from) and (p_to is null or e.recorded_on<=p_to)
        and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
        and (p_method='all' or e.method=p_method)
        and (p_status='all' or p_status='recorded' and e.reversal_of is null and r.id is null
          or p_status='reversed' and r.id is not null or p_status='reversal' and e.reversal_of is not null)
      order by case when p_sort='oldest' then e.recorded_at end asc,
        case when p_sort='newest' then e.recorded_at end desc,e.id limit 13 offset p_offset
    ) q));
end $$;

reset role;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;
