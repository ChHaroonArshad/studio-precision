-- Existing membership assignments are immutable payment obligations. Entries are append-only.
create table public.payment_entries (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  obligation_id uuid not null,
  request_id uuid not null,
  receipt_number bigint not null check (receipt_number > 0),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  method text not null check (method in ('cash','bank_transfer')),
  reference text check (char_length(reference) between 1 and 120),
  memo text not null check (char_length(memo)<=500),
  reversal_of uuid,
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_on date not null,
  timezone text not null,
  unique (gym_id,receipt_number),
  unique (gym_id,request_id),
  unique (gym_id,member_id,obligation_id,id),
  unique (gym_id,reversal_of),
  foreign key (gym_id,member_id,obligation_id) references public.membership_assignments(gym_id,member_id,id) on delete restrict,
  foreign key (gym_id,member_id,obligation_id,reversal_of) references public.payment_entries(gym_id,member_id,obligation_id,id) on delete restrict,
  foreign key (gym_id,recorded_by) references public.gym_members(gym_id,user_id) on delete restrict,
  check (reversal_of is null or (reversal_of<>id and char_length(btrim(memo))>0)),
  check (method<>'bank_transfer' or reversal_of is not null or reference is not null)
);
create index payment_entries_obligation on public.payment_entries(gym_id,obligation_id,recorded_on desc,id);
create index payment_entries_member on public.payment_entries(gym_id,member_id,recorded_on desc,id);
create index payment_entries_gym_date on public.payment_entries(gym_id,recorded_on desc,id);
alter table public.payment_entries enable row level security;
revoke all on public.payment_entries from public,anon,authenticated,service_role;

create role studio_payment_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_payment_operator to current_user with inherit false, set true;
grant usage on schema public,studio_private to studio_payment_operator;
grant execute on function studio_private.request_user_id() to studio_payment_operator;
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_payment_operator;
revoke studio_tenant_policy_reader from current_user;
grant select (gym_id,id,user_id,status,full_name,member_number) on public.members to studio_payment_operator;
grant select (gym_id,member_id,id,plan_name,starts_on,ends_before,price_minor,currency,currency_minor_digits)
  on public.membership_assignments to studio_payment_operator;
grant select(gym_id,timezone) on public.gym_settings to studio_payment_operator;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_payment_operator;
grant select(id,gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,reference,memo,reversal_of,recorded_at,recorded_on,timezone),
  insert(gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,reference,memo,reversal_of,recorded_by,recorded_at,recorded_on,timezone)
  on public.payment_entries to studio_payment_operator;

create policy billing_member_scope on public.members for select to studio_payment_operator using (
  studio_private.has_active_gym_access(gym_id,'gym_admin') or (status='active' and user_id=(select studio_private.request_user_id())
  and studio_private.has_active_gym_access(gym_id,'member')));
create policy billing_term_scope on public.membership_assignments for select to studio_payment_operator using (
  studio_private.has_active_gym_access(gym_id,'gym_admin') or exists(select 1 from public.members m
  where (m.gym_id,m.id)=(membership_assignments.gym_id,membership_assignments.member_id) and m.status='active'
    and m.user_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(m.gym_id,'member')));
create policy billing_clock_admin on public.gym_settings for select to studio_payment_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy billing_fence_admin on studio_private.trainer_assignment_fences for all to studio_payment_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin')) with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy billing_entry_scope on public.payment_entries for select to studio_payment_operator using (
  studio_private.has_active_gym_access(gym_id,'gym_admin') or exists(select 1 from public.members m
  where (m.gym_id,m.id)=(payment_entries.gym_id,payment_entries.member_id) and m.status='active'
    and m.user_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(m.gym_id,'member')));
create policy billing_entry_create on public.payment_entries for insert to studio_payment_operator with check (
  studio_private.has_active_gym_access(gym_id,'gym_admin') and recorded_by=(select studio_private.request_user_id()));

create function studio_private.record_manual_payment(p_gym uuid,p_term uuid,p_request uuid,p_amount bigint,p_method text,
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

create function studio_private.billing_workspace(p_gym uuid,p_view text,p_search text,p_from date,p_to date,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin');
  customer boolean:=studio_private.has_active_gym_access(p_gym,'member');
  needle text:=lower(left(btrim(coalesce(p_search,'')),120));
begin
  if not (admin or customer) then raise insufficient_privilege; end if;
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
    where a.gym_id=p_gym and (p_from is null or a.starts_on>=p_from) and (p_to is null or a.starts_on<=p_to)
      and (not admin or needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
    order by a.starts_on desc,a.id limit 13 offset greatest(0,least(coalesce(p_offset,0),1200))) row));
end
$$;

create function studio_private.payment_receipt(p_gym uuid,p_entry uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin'); receipt jsonb;
begin
  if not (admin or studio_private.has_active_gym_access(p_gym,'member')) then raise insufficient_privilege; end if;
  select to_jsonb(row) into receipt from (
    select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,e.recorded_on,
      a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,e.recorded_at,e.timezone,
      case when admin then e.memo end as memo,
      (select r.id from public.payment_entries r where r.gym_id=e.gym_id and r.reversal_of=e.id) as reversed_by
    from public.payment_entries e join public.membership_assignments a on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
    join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id) where e.gym_id=p_gym and e.id=p_entry
  ) row;
  if not found then raise insufficient_privilege; end if;
  return receipt;
end
$$;

grant create on schema studio_private to studio_payment_operator;
revoke all on function studio_private.record_manual_payment(uuid,uuid,uuid,bigint,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.record_manual_payment(uuid,uuid,uuid,bigint,text,text,text,uuid) to authenticated;
alter function studio_private.record_manual_payment(uuid,uuid,uuid,bigint,text,text,text,uuid) owner to studio_payment_operator;
revoke all on function studio_private.billing_workspace(uuid,text,text,date,date,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.billing_workspace(uuid,text,text,date,date,integer) to authenticated;
alter function studio_private.billing_workspace(uuid,text,text,date,date,integer) owner to studio_payment_operator;
revoke all on function studio_private.payment_receipt(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.payment_receipt(uuid,uuid) to authenticated;
alter function studio_private.payment_receipt(uuid,uuid) owner to studio_payment_operator;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;

do $$ begin
  if not has_schema_privilege('studio_payment_operator','studio_private','USAGE')
    or not has_schema_privilege('studio_payment_operator','public','USAGE')
    or has_schema_privilege('studio_payment_operator','studio_private','CREATE')
    or has_schema_privilege('studio_payment_operator','public','CREATE')
    or not has_function_privilege('studio_payment_operator','studio_private.request_user_id()','EXECUTE')
    or not has_function_privilege('studio_payment_operator','studio_private.has_active_gym_access(uuid,text)','EXECUTE')
  then raise insufficient_privilege; end if;
end $$;

create function public.record_manual_payment(p_gym uuid,p_term uuid,p_request uuid,p_amount bigint,p_method text,p_reference text,p_memo text,p_reversal uuid) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.record_manual_payment($1,$2,$3,$4,$5,$6,$7,$8)
$$;
revoke all on function public.record_manual_payment(uuid,uuid,uuid,bigint,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.record_manual_payment(uuid,uuid,uuid,bigint,text,text,text,uuid) to authenticated;

create function public.billing_workspace(p_gym uuid,p_view text,p_search text,p_from date default null,p_to date default null,p_offset integer default 0) returns jsonb
language sql stable security invoker set search_path='' as $$
  select studio_private.billing_workspace($1,$2,$3,$4,$5,$6)
$$;
revoke all on function public.billing_workspace(uuid,text,text,date,date,integer) from public,anon,authenticated,service_role;
grant execute on function public.billing_workspace(uuid,text,text,date,date,integer) to authenticated;

create function public.payment_receipt(p_gym uuid,p_entry uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select studio_private.payment_receipt($1,$2)
$$;
revoke all on function public.payment_receipt(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.payment_receipt(uuid,uuid) to authenticated;
