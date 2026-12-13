-- Periods are registered through an authorized fixture operation. Intake cannot open a period.
alter table studio_private.synthetic_recurring_consents
  add unique(gym_id,member_id,id);
create table studio_private.synthetic_recurring_periods (
  gym_id uuid not null,
  member_id uuid not null,
  consent_id uuid not null,
  id uuid not null default gen_random_uuid(),
  invoice_ref text not null unique check(invoice_ref ~ '^in_[A-Za-z0-9]{6,64}$'),
  starts_on date not null,
  ends_before date not null,
  primary key(gym_id,member_id,id),
  unique(gym_id,member_id,consent_id,starts_on),
  foreign key(gym_id,member_id,consent_id) references studio_private.synthetic_recurring_consents(gym_id,member_id,id),
  check(isfinite(starts_on) and isfinite(ends_before) and ends_before>starts_on)
);
create table studio_private.synthetic_recurring_inbox (
  event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9]{6,64}$'),
  gym_id uuid not null,
  member_id uuid not null,
  period_id uuid not null,
  kind text not null check (kind in ('invoice.paid','invoice.payment_failed','invoice.voided')),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default clock_timestamp(),
  processed_at timestamptz,
  ready_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0 check(attempts between 0 and 4),
  state text not null default 'queued' check(state in ('queued','leased','processed','review')),
  lease_id uuid,
  reason text check(reason in ('ambiguous_evidence','retry_exhausted','withdrawn_consent')),
  foreign key(gym_id,member_id,period_id) references studio_private.synthetic_recurring_periods(gym_id,member_id,id),
  check((lease_id is not null)=(state='leased')),
  check((processed_at is not null)=(state in ('processed','review')))
);
create index synthetic_recurring_ready on studio_private.synthetic_recurring_inbox(ready_at,received_at,event_id)
  where state in ('queued','leased');
alter table studio_private.synthetic_recurring_periods enable row level security;
alter table studio_private.synthetic_recurring_inbox enable row level security;
revoke all on studio_private.synthetic_recurring_periods,studio_private.synthetic_recurring_inbox from public,anon,authenticated,service_role;

-- Worker credentials are provisioned separately in the disposable lab. The worker only handles evidence.
create role studio_synthetic_recurring_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema studio_private to studio_synthetic_recurring_worker;
grant select on studio_private.synthetic_recurring_periods,studio_private.synthetic_recurring_inbox to studio_online_operator;
grant insert,update(state,ready_at,attempts,lease_id,processed_at,reason) on studio_private.synthetic_recurring_inbox to studio_online_operator;
create policy synthetic_recurring_period_lookup on studio_private.synthetic_recurring_periods for select to studio_online_operator using(true);
create policy synthetic_recurring_inbox_operation on studio_private.synthetic_recurring_inbox to studio_online_operator using(true) with check(true);

create function studio_private.enqueue_synthetic_recurring_event(p_gym uuid,p_member uuid,p_period uuid,p_invoice text,p_event text,p_kind text,p_digest text)
returns text language plpgsql volatile security definer set search_path='' as $$
begin
  if not exists(select from studio_private.synthetic_recurring_periods p
    where (p.gym_id,p.member_id,p.id,p.invoice_ref)=(p_gym,p_member,p_period,p_invoice)) then return 'unknown_period'; end if;
  insert into studio_private.synthetic_recurring_inbox(event_id,gym_id,member_id,period_id,kind,fingerprint)
    values(p_event,p_gym,p_member,p_period,p_kind,p_digest) on conflict(event_id) do nothing;
  if found then return 'queued'; end if;
  if exists(select from studio_private.synthetic_recurring_inbox e where e.event_id=p_event
    and (e.gym_id,e.member_id,e.period_id,e.kind,e.fingerprint)=(p_gym,p_member,p_period,p_kind,p_digest))
    then return 'duplicate'; end if;
  return 'conflict';
end $$;

create function studio_private.claim_synthetic_recurring_event()
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare claimed record; decision_at timestamptz:=clock_timestamp();
begin
  update studio_private.synthetic_recurring_inbox set state='review',processed_at=decision_at,lease_id=null,reason='retry_exhausted'
   where event_id in (select event_id from studio_private.synthetic_recurring_inbox
     where state='leased' and attempts=4 and ready_at<=decision_at order by ready_at,event_id limit 10 for update skip locked);
  update studio_private.synthetic_recurring_inbox e set state='leased',lease_id=gen_random_uuid(),
    attempts=e.attempts+1,ready_at=decision_at+interval '2 minutes'
    where event_id=(select q.event_id from studio_private.synthetic_recurring_inbox q
      where q.state in ('queued','leased') and q.attempts<4 and q.ready_at<=decision_at
      order by q.ready_at,q.received_at,q.event_id limit 1 for update skip locked)
    returning e.event_id,e.gym_id,e.member_id,e.period_id,e.kind,e.fingerprint,e.lease_id,e.attempts into claimed;
  return case when found then to_jsonb(claimed) end;
end $$;

create function studio_private.finish_synthetic_recurring_event(p_event text,p_lease uuid,p_outcome text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare decision_at timestamptz:=clock_timestamp();
begin
  if p_outcome is null or p_outcome not in ('processed','review','retry') then raise invalid_parameter_value; end if;
  update studio_private.synthetic_recurring_inbox e set
    state=case when p_outcome='retry' then case when e.attempts=4 then 'review' else 'queued' end else p_outcome end,
    reason=case when p_outcome='review' then 'ambiguous_evidence' when p_outcome='retry' and e.attempts=4 then 'retry_exhausted' end,
    processed_at=case when p_outcome<>'retry' or e.attempts=4 then decision_at end,
    ready_at=decision_at+make_interval(secs=>30*e.attempts),lease_id=null
    where (e.event_id,e.lease_id)=(p_event,p_lease) and e.state='leased' and e.ready_at>decision_at;
  return found;
end $$;
revoke all on function studio_private.enqueue_synthetic_recurring_event(uuid,uuid,uuid,text,text,text,text),
  studio_private.claim_synthetic_recurring_event(),studio_private.finish_synthetic_recurring_event(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.enqueue_synthetic_recurring_event(uuid,uuid,uuid,text,text,text,text),
  studio_private.claim_synthetic_recurring_event(),studio_private.finish_synthetic_recurring_event(text,uuid,text) to studio_synthetic_recurring_worker;
grant studio_online_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_online_operator;
alter function studio_private.enqueue_synthetic_recurring_event(uuid,uuid,uuid,text,text,text,text) owner to studio_online_operator;
alter function studio_private.claim_synthetic_recurring_event() owner to studio_online_operator;
alter function studio_private.finish_synthetic_recurring_event(text,uuid,text) owner to studio_online_operator;
revoke create on schema studio_private from studio_online_operator;
revoke studio_online_operator from current_user;
