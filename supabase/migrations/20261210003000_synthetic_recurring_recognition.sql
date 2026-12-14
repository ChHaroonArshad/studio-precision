-- Recognition uses an already saved term. An inbox fingerprint is never settlement evidence.
alter table studio_private.synthetic_recurring_inbox add unique(gym_id,member_id,event_id);
create table studio_private.synthetic_recurring_recognitions (
  gym_id uuid not null,
  member_id uuid not null,
  event_id text not null,
  term_id uuid not null,
  reviewed_by uuid not null,
  reviewed_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,member_id,event_id),
  foreign key(gym_id,member_id,event_id) references studio_private.synthetic_recurring_inbox(gym_id,member_id,event_id),
  foreign key(gym_id,member_id,term_id) references studio_private.billing_obligations(gym_id,member_id,term_id),
  foreign key(gym_id,reviewed_by) references public.gym_members(gym_id,user_id)
);
alter table studio_private.synthetic_recurring_recognitions enable row level security;
revoke all on studio_private.synthetic_recurring_recognitions from public,anon,authenticated,service_role;
grant select(gym_id,member_id,event_id,term_id),insert(gym_id,member_id,event_id,term_id,reviewed_by)
  on studio_private.synthetic_recurring_recognitions to studio_synthetic_recurring_reviewer;
create policy recurring_recognition_read on studio_private.synthetic_recurring_recognitions for select to studio_synthetic_recurring_reviewer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy recurring_recognition_insert on studio_private.synthetic_recurring_recognitions for insert to studio_synthetic_recurring_reviewer
  with check(studio_private.has_active_gym_access(gym_id,'gym_admin') and reviewed_by=studio_private.request_user_id());
grant select(reason) on studio_private.synthetic_recurring_inbox to studio_synthetic_recurring_reviewer;
grant select(starts_on,ends_before) on studio_private.synthetic_recurring_periods to studio_synthetic_recurring_reviewer;
grant select(amount_minor,currency,digits,duration_months) on studio_private.synthetic_recurring_consents to studio_synthetic_recurring_reviewer;
grant select(full_name) on public.members to studio_synthetic_recurring_reviewer;
grant select(starts_on,ends_before,price_minor,currency,currency_minor_digits,duration_months,plan_name,plan_id)
  on public.membership_assignments to studio_synthetic_recurring_reviewer;
grant studio_payment_operator,studio_operation_budget_writer to current_user with inherit true,set false;
grant execute on function studio_private.recognize_billing_obligation(uuid,uuid) to studio_synthetic_recurring_reviewer;
grant execute on function studio_private.consume_operation_budget(text) to studio_synthetic_recurring_reviewer;
revoke studio_payment_operator,studio_operation_budget_writer from current_user;

create function studio_private.synthetic_recurring_review_rows(p_gym uuid,p_event text)
returns table(event_id text,member_id uuid,full_name text,starts_on date,ends_before date,amount_minor bigint,
  currency text,digits smallint,term_id uuid)
language sql stable security invoker set search_path='' as $$
  select e.event_id,m.id,m.full_name,p.starts_on,p.ends_before,c.amount_minor,c.currency,c.digits,t.id
  from studio_private.synthetic_recurring_inbox e
  join studio_private.synthetic_recurring_periods p on (p.gym_id,p.member_id,p.id)=(e.gym_id,e.member_id,e.period_id)
  join studio_private.synthetic_recurring_consents c on (c.gym_id,c.member_id,c.id)=(p.gym_id,p.member_id,p.consent_id)
  join public.members m on (m.gym_id,m.id,m.user_id)=(e.gym_id,e.member_id,c.actor_id) and m.status='active'
  join public.gym_members gm on (gm.gym_id,gm.user_id)=(e.gym_id,c.actor_id) and gm.role='member' and gm.status='active'
  join public.membership_assignments previous on (previous.gym_id,previous.member_id,previous.id)=(e.gym_id,e.member_id,c.term_id)
    and previous.access_state='available' and previous.ends_before=p.starts_on
  left join public.membership_assignments t on (t.gym_id,t.member_id,t.starts_on,t.ends_before)=(e.gym_id,e.member_id,p.starts_on,p.ends_before)
    and t.access_state='available'
    and (t.plan_id,t.plan_name,t.price_minor,t.currency,t.currency_minor_digits,t.duration_months)=
      (previous.plan_id,previous.plan_name,c.amount_minor,c.currency,c.digits,c.duration_months)
  where e.gym_id=p_gym and (p_event is null or e.event_id=p_event)
    and e.kind='invoice.paid' and e.state='review' and e.reason='ledger_approval_required'
    and c.withdrawn_at is null and studio_private.application_identity_active(c.actor_id)
    and not exists(select from studio_private.synthetic_recurring_recognitions r
      where (r.gym_id,r.member_id,r.event_id)=(e.gym_id,e.member_id,e.event_id))
  order by e.received_at desc,e.event_id limit 12
$$;

create function studio_private.read_synthetic_recurring_reviews(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r)-'member_id'||jsonb_build_object('amount_minor',r.amount_minor::text)),'[]'::jsonb)
    from studio_private.synthetic_recurring_review_rows(p_gym,null) r);
end $$;

create function studio_private.recognize_synthetic_recurring_review(p_gym uuid,p_event text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare target record; result text;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_event is null or p_event !~ '^evt_[A-Za-z0-9]{6,64}$' then raise invalid_parameter_value; end if;
  if not studio_private.consume_operation_budget('billing_write') then return 'limited'; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if exists(select from studio_private.synthetic_recurring_recognitions r where (r.gym_id,r.event_id)=(p_gym,p_event))
    then return 'already_recognized'; end if;
  select * into target from studio_private.synthetic_recurring_review_rows(p_gym,p_event);
  if not found or target.term_id is null then return 'unavailable'; end if;
  result:=studio_private.recognize_billing_obligation(p_gym,target.term_id);
  if result is null or result not in ('recognized','already_recognized') then return 'unavailable'; end if;
  insert into studio_private.synthetic_recurring_recognitions(gym_id,member_id,event_id,term_id,reviewed_by)
    values(p_gym,target.member_id,p_event,target.term_id,studio_private.request_user_id());
  return 'recognized';
end $$;

create function public.read_synthetic_recurring_reviews(p_gym uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.read_synthetic_recurring_reviews($1) $$;
create function public.recognize_synthetic_recurring_review(p_gym uuid,p_event text) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.recognize_synthetic_recurring_review($1,$2) $$;
revoke all on function studio_private.synthetic_recurring_review_rows(uuid,text),
  studio_private.read_synthetic_recurring_reviews(uuid),studio_private.recognize_synthetic_recurring_review(uuid,text),
  public.read_synthetic_recurring_reviews(uuid),public.recognize_synthetic_recurring_review(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function studio_private.read_synthetic_recurring_reviews(uuid),studio_private.recognize_synthetic_recurring_review(uuid,text),
  public.read_synthetic_recurring_reviews(uuid),public.recognize_synthetic_recurring_review(uuid,text) to authenticated;
grant studio_synthetic_recurring_reviewer to current_user with inherit false,set true;
grant create on schema studio_private to studio_synthetic_recurring_reviewer;
alter function studio_private.synthetic_recurring_review_rows(uuid,text) owner to studio_synthetic_recurring_reviewer;
alter function studio_private.read_synthetic_recurring_reviews(uuid) owner to studio_synthetic_recurring_reviewer;
alter function studio_private.recognize_synthetic_recurring_review(uuid,text) owner to studio_synthetic_recurring_reviewer;
revoke create on schema studio_private from studio_synthetic_recurring_reviewer;
revoke studio_synthetic_recurring_reviewer from current_user;
