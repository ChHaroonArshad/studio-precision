-- Provider metadata is private. The existing payment_entries table remains the ledger.
alter table public.payment_entries add constraint payment_entries_gym_id_key unique(gym_id,id);

create table studio_private.payment_connections (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  provider text not null check (provider in ('simulator','safepay')),
  merchant_ref text not null check (merchant_ref ~ '^[A-Za-z0-9_-]{1,96}$'),
  status text not null default 'disabled' check (status in ('disabled','sandbox')),
  unique(provider,merchant_ref),
  unique(gym_id,provider),
  unique(gym_id,id)
);

create table studio_private.checkout_attempts (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  term_id uuid not null,
  connection_id uuid not null,
  requested_by uuid not null,
  request_id uuid not null,
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  digits integer not null check (digits between 0 and 3),
  timezone text not null,
  created_at timestamptz not null default clock_timestamp(),
  created_on date not null,
  state text not null default 'initiated'
    check (state in ('initiated','pending','authorized','settled','failed','cancelled','refunded','disputed')),
  reconciliation text not null default 'pending' check (reconciliation in ('pending','matched','review')),
  receipt_id uuid,
  unique(gym_id,id),
  unique(gym_id,id,connection_id),
  unique(gym_id,requested_by,request_id),
  foreign key(gym_id,member_id,term_id) references studio_private.billing_obligations(gym_id,member_id,term_id),
  foreign key(gym_id,connection_id) references studio_private.payment_connections(gym_id,id),
  foreign key(gym_id,requested_by) references public.gym_members(gym_id,user_id),
  foreign key(gym_id,member_id,term_id,receipt_id) references public.payment_entries(gym_id,member_id,obligation_id,id)
);
create unique index checkout_one_open on studio_private.checkout_attempts(gym_id,term_id)
  where state in ('initiated','pending','authorized');
create index checkout_gym_date on studio_private.checkout_attempts(gym_id,created_on desc,id);
create index checkout_term_review on studio_private.checkout_attempts(gym_id,term_id) where reconciliation='review';
create index checkout_member_date on studio_private.checkout_attempts(gym_id,member_id,created_on desc,id);

create table studio_private.online_transactions (
  gym_id uuid not null,
  connection_id uuid not null,
  transaction_ref text not null check (transaction_ref ~ '^[A-Za-z0-9_-]{1,96}$'),
  attempt_id uuid not null,
  primary key(connection_id,transaction_ref),
  unique(gym_id,attempt_id),
  foreign key(gym_id,connection_id) references studio_private.payment_connections(gym_id,id),
  foreign key(gym_id,attempt_id,connection_id) references studio_private.checkout_attempts(gym_id,id,connection_id)
);

create table studio_private.verified_payment_events (
  gym_id uuid not null,
  connection_id uuid not null,
  event_ref text not null check (event_ref ~ '^[A-Za-z0-9_-]{1,96}$'),
  attempt_id uuid not null,
  event_kind text not null check (event_kind in ('pending','authorized','settled','failed','cancelled','refunded','disputed')),
  amount_minor bigint not null check (amount_minor between 1 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  received_at timestamptz not null default clock_timestamp(),
  primary key(connection_id,event_ref),
  foreign key(gym_id,connection_id) references studio_private.payment_connections(gym_id,id),
  foreign key(gym_id,attempt_id,connection_id) references studio_private.checkout_attempts(gym_id,id,connection_id)
);
create index verified_payment_events_attempt on studio_private.verified_payment_events(gym_id,attempt_id,received_at desc);

create table studio_private.online_refunds (
  gym_id uuid not null,
  attempt_id uuid not null,
  requested_by uuid,
  requested_at timestamptz not null default clock_timestamp(),
  state text not null default 'requested' check (state in ('requested','confirmed')),
  receipt_id uuid,
  primary key(gym_id,attempt_id),
  foreign key(gym_id,attempt_id) references studio_private.checkout_attempts(gym_id,id),
  foreign key(gym_id,requested_by) references public.gym_members(gym_id,user_id),
  foreign key(gym_id,receipt_id) references public.payment_entries(gym_id,id)
);

create table studio_private.online_subscription_preferences (
  gym_id uuid not null,
  member_id uuid not null,
  opted_in boolean not null,
  next_review_on date,
  changed_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,member_id),
  foreign key(gym_id,member_id) references public.members(gym_id,id)
);

create role studio_online_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_online_ingest nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_online_operator to current_user with inherit false,set true;
grant usage on schema studio_private,public to studio_online_operator;
grant usage on schema studio_private to studio_online_ingest;

do $$
declare relation text;
begin
  foreach relation in array array['payment_connections','checkout_attempts','online_transactions',
    'verified_payment_events','online_refunds','online_subscription_preferences'] loop
    execute format('alter table studio_private.%I enable row level security',relation);
    execute format('revoke all on studio_private.%I from public,anon,authenticated,service_role',relation);
    execute format('create policy online_operation on studio_private.%I to studio_online_operator using (true) with check (true)',relation);
  end loop;
end
$$;
grant select on studio_private.payment_connections,studio_private.checkout_attempts,studio_private.online_transactions,
  studio_private.verified_payment_events,studio_private.online_refunds,studio_private.online_subscription_preferences to studio_online_operator;
grant insert on studio_private.checkout_attempts,studio_private.online_transactions,studio_private.verified_payment_events,
  studio_private.online_refunds,studio_private.online_subscription_preferences to studio_online_operator;
grant update(state,reconciliation,receipt_id) on studio_private.checkout_attempts to studio_online_operator;
grant update(state,receipt_id) on studio_private.online_refunds to studio_online_operator;
grant update(opted_in,next_review_on,changed_at) on studio_private.online_subscription_preferences to studio_online_operator;

grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_online_operator;
revoke studio_tenant_policy_reader from current_user;
grant studio_operation_budget_writer to current_user with inherit true,set false;
grant execute on function studio_private.consume_operation_budget(text) to studio_online_operator;
revoke studio_operation_budget_writer from current_user;

grant select(gym_id) on studio_private.trainer_assignment_fences to studio_online_operator;
grant insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_online_operator;
grant select(gym_id,member_id,term_id) on studio_private.billing_obligations to studio_online_operator;
grant select(gym_id,id,user_id,status,full_name,member_number) on public.members to studio_online_operator;
grant select(gym_id,member_id,id,price_minor,currency,currency_minor_digits,plan_name,ends_before) on public.membership_assignments to studio_online_operator;
grant select(gym_id,timezone) on public.gym_settings to studio_online_operator;
grant select(gym_id,id,obligation_id,amount_minor,reversal_of,receipt_number) on public.payment_entries to studio_online_operator;
grant insert(gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,reference,memo,reversal_of,
  recorded_by,recorded_at,recorded_on,timezone) on public.payment_entries to studio_online_operator;
create policy online_fence on studio_private.trainer_assignment_fences to studio_online_operator using (true) with check (true);
create policy online_obligation on studio_private.billing_obligations for select to studio_online_operator using (true);
create policy online_member on public.members for select to studio_online_operator using (true);
create policy online_term on public.membership_assignments for select to studio_online_operator using (true);
create policy online_clock on public.gym_settings for select to studio_online_operator using (true);
create policy online_ledger_read on public.payment_entries for select to studio_online_operator using (true);
create policy online_ledger_append on public.payment_entries for insert to studio_online_operator with check (method='online');

alter table public.payment_entries drop constraint payment_entries_method_check;
alter table public.payment_entries add constraint payment_entries_method_check check(method in ('cash','bank_transfer','online'));

create function studio_private.checkout_reserved(gym uuid,term uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from studio_private.checkout_attempts a where (a.gym_id,a.term_id)=($1,$2)
   and (a.state in ('initiated','pending','authorized') or a.reconciliation='review'))
$$;

create function studio_private.guard_online_ledger() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.method='online' and current_user<>'studio_online_operator' then
    raise exception 'Online entries require provider confirmation' using errcode='55000';
  end if;
  if new.method<>'online' and new.reversal_of is null and current_user='studio_payment_operator' then
    if studio_private.checkout_reserved(new.gym_id,new.obligation_id) then
      raise exception 'An online attempt is awaiting resolution' using errcode='55000';
    end if;
  end if;
  return new;
end
$$;
create trigger online_ledger_insert_guard before insert on public.payment_entries
  for each row execute function studio_private.guard_online_ledger();

create function studio_private.start_checkout(gym uuid,term uuid,request uuid) returns uuid
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); target record; connection record; attempt uuid; remaining bigint;
begin
  if not studio_private.has_active_gym_access(gym,'member') then raise insufficient_privilege; end if;
  if request is null or not studio_private.consume_operation_budget('billing_write') then return null; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(gym) on conflict(gym_id) do update set gym_id=excluded.gym_id;
  select t.member_id,t.price_minor,t.currency,t.currency_minor_digits,s.timezone into target
    from public.membership_assignments t
    join studio_private.billing_obligations o on (o.gym_id,o.member_id,o.term_id)=(t.gym_id,t.member_id,t.id)
    join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
    join public.gym_settings s on s.gym_id=t.gym_id
    where t.gym_id=gym and t.id=term and m.status='active' and m.user_id=actor
      and studio_private.has_active_gym_access(gym,'member');
  if not found then raise insufficient_privilege; end if;
  select a.id into attempt from studio_private.checkout_attempts a
    where a.gym_id=gym and a.requested_by=actor and a.request_id=request and a.term_id=term;
  if found then return attempt; end if;
  select a.id into attempt from studio_private.checkout_attempts a where a.gym_id=gym and a.term_id=term
    and (a.state in ('initiated','pending','authorized') or a.reconciliation='review')
    order by (a.reconciliation='review') desc,a.created_at desc,a.id limit 1;
  if found then return attempt; end if;
  select c.id into connection from studio_private.payment_connections c
    where c.gym_id=gym and c.provider='simulator' and c.status='sandbox';
  if not found then return null; end if;
  select (target.price_minor-coalesce(sum(case when e.reversal_of is null then e.amount_minor else -e.amount_minor end),0))::bigint
    into remaining from public.payment_entries e where e.gym_id=gym and e.obligation_id=term;
  if remaining<=0 then return null; end if;
  insert into studio_private.checkout_attempts(gym_id,member_id,term_id,connection_id,requested_by,request_id,amount_minor,currency,digits,timezone,created_on)
    values(gym,target.member_id,term,connection.id,actor,request,remaining,target.currency,target.currency_minor_digits,target.timezone,
      (clock_timestamp() at time zone target.timezone)::date) returning id into attempt;
  insert into studio_private.online_transactions(gym_id,connection_id,transaction_ref,attempt_id)
    values(gym,connection.id,attempt::text,attempt);
  return attempt;
exception when unique_violation then return null;
end
$$;

create function studio_private.request_online_refund(gym uuid,attempt uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('billing_write') then return false; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(gym,'gym_admin') then raise insufficient_privilege; end if;
  insert into studio_private.online_refunds(gym_id,attempt_id,requested_by)
    select gym,a.id,studio_private.request_user_id() from studio_private.checkout_attempts a
    where a.gym_id=gym and a.id=attempt and a.state='settled' and a.reconciliation='matched'
    on conflict do nothing;
  return exists(select 1 from studio_private.online_refunds r where r.gym_id=gym and r.attempt_id=attempt and r.state='requested');
end
$$;

create function studio_private.set_online_preference(gym uuid,enabled boolean) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(gym,'member') or enabled is null then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('billing_write') then return false; end if;
  insert into studio_private.online_subscription_preferences(gym_id,member_id,opted_in,next_review_on)
    select gym,m.id,enabled,case when enabled then (select max(t.ends_before) from public.membership_assignments t
      where t.gym_id=gym and t.member_id=m.id) end
    from public.members m where m.gym_id=gym and m.status='active' and m.user_id=studio_private.request_user_id()
    on conflict(gym_id,member_id) do update set opted_in=excluded.opted_in,next_review_on=excluded.next_review_on,changed_at=clock_timestamp();
  return found;
end
$$;

create function studio_private.read_online_payments(gym uuid,selected uuid,search text,start_on date,end_on date,page_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(gym,'gym_admin');
begin
  if not admin and not studio_private.has_active_gym_access(gym,'member') then raise insufficient_privilege; end if;
  if page_offset is null or page_offset not between 0 and 1200 or char_length(search)>120
    or (start_on is not null and end_on is not null and start_on>end_on) then raise invalid_parameter_value; end if;
  return jsonb_build_object(
    'connected',exists(select 1 from studio_private.payment_connections c where c.gym_id=gym and c.provider='simulator' and c.status='sandbox'),
    'preference',(select jsonb_build_object('opted_in',p.opted_in,'next_review_on',p.next_review_on)
      from studio_private.online_subscription_preferences p join public.members m on (m.gym_id,m.id)=(p.gym_id,p.member_id)
      where not admin and p.gym_id=gym and m.status='active' and m.user_id=studio_private.request_user_id()),
    'attempts',coalesce((select jsonb_agg(to_jsonb(items) order by items.created_at desc,items.id) from (
      select a.id,a.term_id,a.amount_minor::text,a.currency,a.digits,a.state,a.reconciliation,a.receipt_id,a.created_at,a.created_on,
        t.plan_name,c.provider,case when admin then m.full_name end as member_name,r.state as refund_state,r.receipt_id as refund_receipt_id,
        case when admin then x.transaction_ref end as provider_transaction,
        case when admin then (select count(*)::int from studio_private.verified_payment_events e
          where e.gym_id=gym and e.attempt_id=a.id and e.event_kind='disputed') end as disputes
      from studio_private.checkout_attempts a join public.members m on (m.gym_id,m.id)=(a.gym_id,a.member_id)
      join public.membership_assignments t on (t.gym_id,t.id)=(a.gym_id,a.term_id)
      join studio_private.payment_connections c on (c.gym_id,c.id)=(a.gym_id,a.connection_id)
      join studio_private.online_transactions x on (x.gym_id,x.attempt_id)=(a.gym_id,a.id)
      left join studio_private.online_refunds r on (r.gym_id,r.attempt_id)=(a.gym_id,a.id)
      where a.gym_id=gym and (admin or (m.status='active' and m.user_id=studio_private.request_user_id()))
        and (selected is null or a.id=selected) and (start_on is null or a.created_on>=start_on)
        and (end_on is null or a.created_on<=end_on)
        and (not admin or search is null or position(lower(search) in lower(m.full_name || ' ' || m.member_number))>0)
      order by a.created_at desc,a.id offset page_offset limit 13
    ) items),'[]'::jsonb)
  );
end
$$;

create function studio_private.apply_payment_event(provider_name text,merchant text,transaction_key text,event_key text,
  event_type text,event_amount bigint,event_currency text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare route record; attempt studio_private.checkout_attempts%rowtype; row_id uuid; booked timestamptz; balance bigint;
begin
  select x.gym_id,x.attempt_id,x.connection_id into route from studio_private.online_transactions x
    join studio_private.payment_connections c on (c.gym_id,c.id)=(x.gym_id,x.connection_id)
    where c.provider=provider_name and c.merchant_ref=merchant and x.transaction_ref=transaction_key;
  if not found then return 'unknown'; end if;
  -- Manual payments use the same tenant lock, including receipt numbering.
  insert into studio_private.trainer_assignment_fences(gym_id) values(route.gym_id)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  select * into attempt from studio_private.checkout_attempts where id=route.attempt_id;
  if event_amount is distinct from attempt.amount_minor or event_currency is distinct from attempt.currency then return 'mismatch'; end if;
  insert into studio_private.verified_payment_events(gym_id,connection_id,event_ref,attempt_id,event_kind,amount_minor,currency)
    values(route.gym_id,route.connection_id,event_key,attempt.id,event_type,event_amount,event_currency) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  if event_type='disputed' and attempt.receipt_id is not null and attempt.state<>'refunded' then
    -- A dispute is an exception, not evidence of money movement.
    update studio_private.checkout_attempts a set state='disputed',reconciliation='review' where a.id=attempt.id;
    return 'review';
  end if;
  if event_type='refunded' then
    if attempt.receipt_id is null then
      update studio_private.checkout_attempts a set reconciliation='review' where a.id=attempt.id;
      return 'review';
    end if;
    if exists(select 1 from public.payment_entries e where e.gym_id=attempt.gym_id and e.reversal_of=attempt.receipt_id) then return 'ignored'; end if;
  elsif event_type='settled' and attempt.receipt_id is null then
    -- Keep out-of-order prior refunds in review until their settlement can be safely allocated.
    if exists(select 1 from studio_private.verified_payment_events e where e.gym_id=attempt.gym_id
      and e.attempt_id=attempt.id and e.event_kind in ('refunded','disputed')) then
      update studio_private.checkout_attempts a set reconciliation='review' where a.id=attempt.id;
      return 'review';
    end if;
    select (t.price_minor-coalesce((select sum(case when e.reversal_of is null then e.amount_minor else -e.amount_minor end)
      from public.payment_entries e where e.gym_id=attempt.gym_id and e.obligation_id=attempt.term_id),0))::bigint into balance
      from public.membership_assignments t where t.gym_id=attempt.gym_id and t.id=attempt.term_id;
    if balance is null or balance<attempt.amount_minor then
      update studio_private.checkout_attempts a set state='settled',reconciliation='review' where a.id=attempt.id;
      return 'review';
    end if;
  else
    if attempt.state in ('initiated','pending','authorized') and event_type in ('pending','authorized','failed','cancelled')
      and not (attempt.state='authorized' and event_type='pending') then
      update studio_private.checkout_attempts a set state=event_type where a.id=attempt.id;
      return 'updated';
    end if;
    return 'ignored';
  end if;

  booked:=clock_timestamp();
  insert into public.payment_entries(gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,reference,
    memo,reversal_of,recorded_by,recorded_at,recorded_on,timezone)
    select attempt.gym_id,attempt.member_id,attempt.term_id,gen_random_uuid(),coalesce(max(e.receipt_number),0)+1,
      attempt.amount_minor,'online',transaction_key,
      case when event_type='refunded' then 'Confirmed provider refund' else 'Confirmed provider settlement' end,
      case when event_type='refunded' then attempt.receipt_id end,attempt.requested_by,booked,(booked at time zone attempt.timezone)::date,attempt.timezone
      from public.payment_entries e where e.gym_id=attempt.gym_id
    returning id into row_id;
  if event_type='refunded' then
    insert into studio_private.online_refunds(gym_id,attempt_id,state,receipt_id)
      values(attempt.gym_id,attempt.id,'confirmed',row_id)
      on conflict(gym_id,attempt_id) do update set state='confirmed',receipt_id=excluded.receipt_id;
    update studio_private.checkout_attempts a set state='refunded',reconciliation='matched' where a.id=attempt.id;
  else
    update studio_private.checkout_attempts a set state='settled',reconciliation='matched',receipt_id=row_id where a.id=attempt.id;
  end if;
  return event_type;
end
$$;

-- This helper returns a server-side transport envelope only after rechecking ownership.
create function studio_private.simulator_payment_details(gym uuid,attempt uuid,refund boolean) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('merchant',c.merchant_ref,'transaction',x.transaction_ref,'amount',a.amount_minor::text,'currency',a.currency)
  from studio_private.checkout_attempts a join studio_private.payment_connections c on (c.gym_id,c.id)=(a.gym_id,a.connection_id)
  join studio_private.online_transactions x on (x.gym_id,x.attempt_id)=(a.gym_id,a.id)
  join public.members m on (m.gym_id,m.id)=(a.gym_id,a.member_id)
  where a.gym_id=$1 and a.id=$2 and c.provider='simulator' and c.status='sandbox' and
    ((not $3 and studio_private.has_active_gym_access($1,'member') and m.status='active'
      and m.user_id=studio_private.request_user_id() and a.state in ('initiated','pending','authorized'))
     or ($3 and studio_private.has_active_gym_access($1,'gym_admin') and a.state='settled'
      and exists(select 1 from studio_private.online_refunds r where r.gym_id=$1 and r.attempt_id=$2 and r.state='requested')))
$$;

grant create on schema studio_private to studio_online_operator;
do $$
declare signature text;
begin
  foreach signature in array array['checkout_reserved(uuid,uuid)','start_checkout(uuid,uuid,uuid)',
    'request_online_refund(uuid,uuid)','set_online_preference(uuid,boolean)',
    'read_online_payments(uuid,uuid,text,date,date,integer)','apply_payment_event(text,text,text,text,text,bigint,text)',
    'simulator_payment_details(uuid,uuid,boolean)'] loop
    execute 'revoke all on function studio_private.'||signature||' from public,anon,authenticated,service_role';
    if signature='checkout_reserved(uuid,uuid)' then
      execute 'grant execute on function studio_private.'||signature||' to studio_payment_operator';
    elsif signature='apply_payment_event(text,text,text,text,text,bigint,text)' then
      execute 'grant execute on function studio_private.'||signature||' to studio_online_ingest';
    else
      execute 'grant execute on function studio_private.'||signature||' to authenticated';
    end if;
    execute 'alter function studio_private.'||signature||' owner to studio_online_operator';
  end loop;
end
$$;
revoke create on schema studio_private from studio_online_operator;
revoke all on function studio_private.guard_online_ledger() from public,anon,authenticated,service_role;
create function public.start_checkout(gym uuid,term uuid,request uuid) returns uuid
  language sql volatile security invoker set search_path='' as $$select studio_private.start_checkout($1,$2,$3)$$;
create function public.request_online_refund(gym uuid,attempt uuid) returns boolean
  language sql volatile security invoker set search_path='' as $$select studio_private.request_online_refund($1,$2)$$;
create function public.set_online_preference(gym uuid,enabled boolean) returns boolean
  language sql volatile security invoker set search_path='' as $$select studio_private.set_online_preference($1,$2)$$;
create function public.read_online_payments(gym uuid,selected uuid,search text,start_on date,end_on date,page_offset integer) returns jsonb
  language sql stable security invoker set search_path='' as $$select studio_private.read_online_payments($1,$2,$3,$4,$5,$6)$$;
create function public.simulator_payment_details(gym uuid,attempt uuid,refund boolean) returns jsonb
  language sql stable security invoker set search_path='' as $$select studio_private.simulator_payment_details($1,$2,$3)$$;

revoke all on function public.start_checkout(uuid,uuid,uuid),public.request_online_refund(uuid,uuid),public.set_online_preference(uuid,boolean),
  public.read_online_payments(uuid,uuid,text,date,date,integer),public.simulator_payment_details(uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.start_checkout(uuid,uuid,uuid),public.request_online_refund(uuid,uuid),public.set_online_preference(uuid,boolean),
  public.read_online_payments(uuid,uuid,text,date,date,integer),public.simulator_payment_details(uuid,uuid,boolean) to authenticated;
revoke studio_online_operator from current_user;
