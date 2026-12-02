-- Durable per-actor budgets for expensive reads and high-impact writes.
-- One row per actor and fixed operation group is retained across windows.
create table studio_private.operation_budgets (
  actor uuid not null references auth.users(id) on delete cascade,
  operation text not null check(operation in ('report','billing_write','platform_write','invitation_accept')),
  minute timestamptz not null,
  used integer not null check(used between 1 and 60),
  primary key(actor,operation)
);
alter table studio_private.operation_budgets enable row level security;
revoke all on studio_private.operation_budgets from public,anon,authenticated,service_role;

create role studio_operation_budget_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_operation_budget_writer to current_user with inherit false,set true;
grant usage on schema studio_private to studio_operation_budget_writer;
grant execute on function studio_private.request_user_id() to studio_operation_budget_writer;
grant select(actor,operation,minute,used),insert(actor,operation,minute,used),update(minute,used)
  on studio_private.operation_budgets to studio_operation_budget_writer;
create policy operation_budget_self on studio_private.operation_budgets to studio_operation_budget_writer
  using (actor=(select studio_private.request_user_id())) with check (actor=(select studio_private.request_user_id()));

create function studio_private.consume_operation_budget(p_operation text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare
  caller uuid:=studio_private.request_user_id();
  window_start timestamptz:=pg_catalog.date_trunc('minute',clock_timestamp());
  maximum int:=case p_operation when 'report' then 30 when 'billing_write' then 30
    when 'platform_write' then 20 when 'invitation_accept' then 15 else 0 end;
begin
  if caller is null or maximum=0 then return false; end if;
  insert into studio_private.operation_budgets as b(actor,operation,minute,used)
    values(caller,p_operation,window_start,1)
    on conflict(actor,operation) do update set minute=greatest(b.minute,excluded.minute),
      used=case when b.minute<excluded.minute then 1 else b.used+1 end
    where b.minute<excluded.minute or b.used<maximum;
  return found;
end
$$;
revoke all on function studio_private.consume_operation_budget(text) from public,anon,authenticated,service_role;
grant execute on function studio_private.consume_operation_budget(text) to studio_report_reader,studio_payment_operator,studio_platform_writer;
grant create on schema studio_private to studio_operation_budget_writer;
alter function studio_private.consume_operation_budget(text) owner to studio_operation_budget_writer;
revoke create on schema studio_private from studio_operation_budget_writer;
revoke studio_operation_budget_writer from current_user;

grant studio_report_reader,studio_payment_operator,studio_platform_writer to current_user with inherit true,set true;
alter function studio_private.gym_report(uuid,date,date) rename to gym_report_aggregate;
revoke all on function studio_private.gym_report_aggregate(uuid,date,date) from public,anon,authenticated,service_role;
grant create on schema studio_private to studio_report_reader;
create function studio_private.gym_report(p_gym uuid,p_from date,p_to date) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('report') then return '{"kind":"limited"}'::jsonb; end if;
  return studio_private.gym_report_aggregate(p_gym,p_from,p_to);
end
$$;
revoke all on function studio_private.gym_report(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function studio_private.gym_report(uuid,date,date) to authenticated;
alter function studio_private.gym_report(uuid,date,date) owner to studio_report_reader;
revoke create on schema studio_private from studio_report_reader;

-- POST is required because the shared request budget is transactionally updated.
create or replace function public.gym_report(p_gym uuid,p_from date default null,p_to date default null) returns jsonb
language sql volatile security invoker set search_path='' as $$
  select studio_private.gym_report($1,$2,$3)
$$;

create or replace function studio_private.record_manual_payment(p_gym uuid,p_term uuid,p_request uuid,p_amount bigint,p_method text,
  p_reference text,p_memo text,p_reversal uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare term record; prior record; original record; paid numeric; serial bigint; zone text; recorded timestamptz;
  reference_text text:=nullif(btrim(p_reference),''); note text:=btrim(coalesce(p_memo,''));
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('billing_write') then return 'rate_limited'; end if;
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

create or replace function studio_private.recognize_billing_obligation(p_gym uuid,p_term uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare target_member uuid; zone text;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('billing_write') then return 'rate_limited'; end if;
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

create or replace function studio_private.platform_provision(p_request uuid,p_name text,p_slug text,p_timezone text,p_currency text,
  p_email text,p_initial_state text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  gym uuid;
  previous record;
  recipient_email text := studio_private.platform_email(p_email);
  clean_name text := pg_catalog.btrim(p_name);
  payload jsonb;
begin
  perform studio_private.platform_lock();
  actor := studio_private.platform_actor('provision');
  if actor is null then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('platform_write') then return 'rate_limited'; end if;
  if p_request is null or clean_name is null or pg_catalog.char_length(clean_name) not between 1 and 200
    or clean_name ~ '[[:cntrl:]]'
    or p_slug is null or pg_catalog.char_length(p_slug) > 80 or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_timezone is null or pg_catalog.char_length(p_timezone) > 100 or p_currency is null or p_currency !~ '^[A-Z]{3}$'
    or recipient_email is null or p_initial_state is null or p_initial_state not in ('active','suspended') then return 'invalid'; end if;
  payload := jsonb_build_array(clean_name,p_slug,p_timezone,p_currency,p_initial_state);
  select requested_by,request_data into previous from studio_private.platform_provisions where request_id = p_request;
  if found then
    return case when previous.requested_by = actor and previous.request_data = payload
      and exists (select from studio_private.platform_invitations i where i.request_id = p_request and i.email = recipient_email)
      then 'unchanged' else 'conflict' end;
  end if;
  if exists(select 1 from studio_private.platform_invitations where request_id = p_request)
    or exists(select 1 from public.gyms where slug = p_slug) then return 'conflict'; end if;
  insert into public.gyms(name,slug,status) values(clean_name,p_slug,'suspended') returning id into gym;
  insert into studio_private.platform_provisions(gym_id,request_id,requested_by,initial_state,request_data)
    values(gym,p_request,actor,p_initial_state,payload);
  insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
    values(gym,p_timezone,p_currency,'[null,null,null,null,null,null,null]'::jsonb);
  insert into studio_private.platform_audit(actor_id,gym_id,action) values(actor,gym,'gym_provisioned');
  perform studio_private.platform_issue(gym,p_request,recipient_email,actor);
  return 'created';
exception when check_violation then return 'invalid';
          when unique_violation then return 'conflict';
end
$$;

create or replace function studio_private.platform_manage_invitation(p_gym uuid,p_request uuid,p_expected uuid,p_email text,p_action text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  existing record;
  previous record;
  recipient_email text := studio_private.platform_email(p_email);
begin
  perform studio_private.platform_lock();
  actor := studio_private.platform_actor('provision');
  if actor is null then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('platform_write') then return 'rate_limited'; end if;
  if p_gym is null or p_action is null or p_action not in ('cancel','issue')
    or (p_action = 'issue' and (recipient_email is null or p_request is null)) then return 'invalid'; end if;
  if not exists(select 1 from studio_private.platform_provisions where gym_id = p_gym and completed_at is null)
    then return 'conflict'; end if;
  if p_action = 'issue' then
    select i.gym_id,i.email into previous from studio_private.platform_invitations i where i.request_id = p_request;
    if found then return case when previous.gym_id = p_gym and previous.email = recipient_email then 'unchanged' else 'conflict' end; end if;
  end if;
  select id,cancelled_at,expires_at into existing from studio_private.platform_invitations
    where gym_id = p_gym and accepted_at is null and cancelled_at is null;
  if existing.id is distinct from p_expected then
    if p_action = 'cancel' and existing.id is null and exists(select 1 from studio_private.platform_invitations
      where id = p_expected and gym_id = p_gym and cancelled_at is not null) then return 'unchanged'; end if;
    return 'conflict';
  end if;
  if p_action = 'cancel' and existing.id is null then return 'conflict'; end if;
  if p_action = 'issue' and existing.id is not null and existing.expires_at > pg_catalog.clock_timestamp() then return 'conflict'; end if;
  if existing.id is not null then
    update studio_private.platform_invitations set cancelled_at = pg_catalog.clock_timestamp() where id = existing.id;
    insert into studio_private.platform_audit(actor_id,gym_id,target_id,action,reason_code)
      values(actor,p_gym,existing.id,'invitation_cancelled',case when p_action = 'issue' then 'expired' else 'operator_request' end);
  end if;
  if p_action = 'cancel' then return 'cancelled'; end if;
  perform studio_private.platform_issue(p_gym,p_request,recipient_email,actor);
  return 'issued';
end
$$;

create or replace function studio_private.platform_gym_status(p_gym uuid,p_expected timestamptz,p_state text,p_reason text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  affected integer;
begin
  perform studio_private.platform_lock();
  actor := studio_private.platform_actor('gym_status');
  if actor is null then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('platform_write') then return 'rate_limited'; end if;
  if p_gym is null or p_expected is null or not pg_catalog.isfinite(p_expected) or p_state is null
    or p_state not in ('active','suspended') or p_reason is null
    or p_reason not in ('client_request','policy_review','access_restored') then return 'invalid'; end if;
  if exists(select 1 from studio_private.platform_provisions where gym_id = p_gym and completed_at is null)
    then return 'conflict'; end if;
  update public.gyms set status = p_state where id = p_gym and updated_at = p_expected and status <> p_state;
  get diagnostics affected = row_count;
  if affected <> 1 then
    insert into studio_private.platform_audit(actor_id,gym_id,action,reason_code) values(actor,p_gym,'operation_denied','stale_gym_state');
    return 'conflict';
  end if;
  insert into studio_private.platform_audit(actor_id,gym_id,action,reason_code)
    values(actor,p_gym,case when p_state = 'active' then 'gym_restored' else 'gym_suspended' end,p_reason);
  return 'updated';
end
$$;

create or replace function studio_private.platform_accept(p_invitation uuid,p_name text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  identity record;
  invitation record;
  target_state text;
  clean_name text := pg_catalog.btrim(p_name);
begin
  perform studio_private.platform_lock();
  select * into identity from studio_private.platform_identity();
  if identity.id is null then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('invitation_accept') then return 'rate_limited'; end if;
  select id,gym_id,email,expires_at,cancelled_at,accepted_by into invitation
    from studio_private.platform_invitations where id = p_invitation;
  if invitation.id is null or invitation.email is distinct from identity.email then return 'unavailable'; end if;
  if invitation.accepted_by is not null then
    return case when invitation.accepted_by = identity.id then 'already_accepted' else 'unavailable' end;
  end if;
  if invitation.cancelled_at is not null then return 'unavailable'; end if;
  if invitation.expires_at <= pg_catalog.clock_timestamp() then return 'expired'; end if;
  if clean_name is null or pg_catalog.char_length(clean_name) not between 1 and 200 or clean_name ~ '[[:cntrl:]]'
    then return 'invalid'; end if;
  select initial_state into target_state from studio_private.platform_provisions
    where gym_id = invitation.gym_id and completed_at is null;
  if not found or not exists(select 1 from public.gyms where id = invitation.gym_id and status = 'suspended')
    or exists(select 1 from public.gym_members where gym_id = invitation.gym_id) then return 'conflict'; end if;
  insert into public.profiles(id,full_name) values(identity.id,clean_name) on conflict (id) do nothing;
  insert into public.gym_members(gym_id,user_id,role,status) values(invitation.gym_id,identity.id,'gym_admin','active');
  update studio_private.platform_invitations set accepted_at = pg_catalog.clock_timestamp(),accepted_by = identity.id where id = invitation.id;
  update studio_private.platform_provisions set completed_at = pg_catalog.clock_timestamp() where gym_id = invitation.gym_id;
  update public.gyms set status = target_state where id = invitation.gym_id;
  insert into studio_private.platform_audit(actor_id,gym_id,target_id,action)
    values(identity.id,invitation.gym_id,invitation.id,'invitation_accepted');
  return 'accepted';
exception when unique_violation then return 'conflict';
end
$$;

revoke studio_report_reader,studio_payment_operator,studio_platform_writer from current_user;
