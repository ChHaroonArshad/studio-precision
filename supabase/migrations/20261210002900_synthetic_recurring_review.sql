create role studio_synthetic_recurring_reviewer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema public,studio_private to studio_synthetic_recurring_reviewer;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text),studio_private.request_user_id() to studio_synthetic_recurring_reviewer;
revoke studio_tenant_policy_reader from current_user;
grant execute on function studio_private.application_identity_active(uuid) to studio_synthetic_recurring_reviewer;
grant studio_online_operator to current_user with inherit true,set false;
grant execute on function studio_private.finish_synthetic_recurring_event(text,uuid,text) to studio_synthetic_recurring_reviewer;
revoke execute on function studio_private.finish_synthetic_recurring_event(text,uuid,text) from studio_synthetic_recurring_worker;
revoke studio_online_operator from current_user;

grant select(gym_id,member_id,id,actor_id,term_id,withdrawn_at) on studio_private.synthetic_recurring_consents to studio_synthetic_recurring_reviewer;
grant select(gym_id,member_id,id,consent_id) on studio_private.synthetic_recurring_periods to studio_synthetic_recurring_reviewer;
grant select(event_id,gym_id,member_id,period_id,kind,state,received_at,lease_id,ready_at),
  update(state,processed_at,lease_id,reason) on studio_private.synthetic_recurring_inbox to studio_synthetic_recurring_reviewer;
grant select(id,status) on public.gyms to studio_synthetic_recurring_reviewer;
grant select(gym_id,id,user_id,status) on public.members to studio_synthetic_recurring_reviewer;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_synthetic_recurring_reviewer;
grant select(gym_id,member_id,id,access_state) on public.membership_assignments to studio_synthetic_recurring_reviewer;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_synthetic_recurring_reviewer;
create policy synthetic_review_consent on studio_private.synthetic_recurring_consents for select to studio_synthetic_recurring_reviewer using(true);
create policy synthetic_review_period on studio_private.synthetic_recurring_periods for select to studio_synthetic_recurring_reviewer using(true);
create policy synthetic_review_event on studio_private.synthetic_recurring_inbox to studio_synthetic_recurring_reviewer using(true) with check(true);
create policy synthetic_review_gym on public.gyms for select to studio_synthetic_recurring_reviewer using(status='active');
create policy synthetic_review_member on public.members for select to studio_synthetic_recurring_reviewer using(status='active');
create policy synthetic_review_membership on public.gym_members for select to studio_synthetic_recurring_reviewer using(role='member' and status='active');
create policy synthetic_review_term on public.membership_assignments for select to studio_synthetic_recurring_reviewer using(access_state='available');
create policy synthetic_review_fence on studio_private.trainer_assignment_fences to studio_synthetic_recurring_reviewer using(true) with check(true);
create index synthetic_recurring_gym_recent on studio_private.synthetic_recurring_inbox(gym_id,received_at desc,event_id);
alter table studio_private.synthetic_recurring_inbox drop constraint synthetic_recurring_inbox_reason_check,
  add constraint synthetic_recurring_inbox_reason_check check(reason in
    ('ambiguous_evidence','retry_exhausted','withdrawn_consent','ineligible_scope','ledger_approval_required'));

create function studio_private.review_synthetic_recurring_event(p_event text,p_lease uuid)
returns text language plpgsql volatile security definer set search_path='' as $$
declare gym uuid; event_row record; reason_code text; next_state text;
begin
  select e.gym_id into gym from studio_private.synthetic_recurring_inbox e
    where (e.event_id,e.lease_id)=(p_event,p_lease) and state='leased' and ready_at>clock_timestamp();
  if not found then return 'stale'; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  select e.gym_id,e.member_id,e.kind,c.actor_id,c.term_id,c.withdrawn_at into event_row
  from studio_private.synthetic_recurring_inbox e
  join studio_private.synthetic_recurring_periods p on (p.gym_id,p.member_id,p.id)=(e.gym_id,e.member_id,e.period_id)
  join studio_private.synthetic_recurring_consents c on (c.gym_id,c.member_id,c.id)=(p.gym_id,p.member_id,p.consent_id)
  where (e.event_id,e.lease_id)=(p_event,p_lease) and e.state='leased' and e.ready_at>clock_timestamp()
  for update of e;
  if not found then return 'stale'; end if;
  if event_row.withdrawn_at is not null then reason_code:='withdrawn_consent';
  elsif not studio_private.application_identity_active(event_row.actor_id) or not exists(
    select from public.members m join public.gyms g on g.id=m.gym_id
    join public.gym_members gm on (gm.gym_id,gm.user_id)=(m.gym_id,m.user_id)
    join public.membership_assignments t on (t.gym_id,t.member_id)=(m.gym_id,m.id)
    where (m.gym_id,m.id,m.user_id,t.id)=(gym,event_row.member_id,event_row.actor_id,event_row.term_id)
  ) then reason_code:='ineligible_scope';
  -- A reported invoice cannot supply Gym Admin recognition of a new obligation.
  elsif event_row.kind='invoice.paid' then reason_code:='ledger_approval_required'; end if;
  next_state:=case when reason_code is null then 'processed' else 'review' end;
  update studio_private.synthetic_recurring_inbox set state=next_state,reason=reason_code,
    processed_at=clock_timestamp(),lease_id=null where event_id=p_event;
  return next_state;
end $$;

create function studio_private.retry_synthetic_recurring_event(p_event text,p_lease uuid)
returns boolean language sql volatile security definer set search_path='' as $$
  select studio_private.finish_synthetic_recurring_event($1,$2,'retry')
$$;

create function studio_private.read_synthetic_recurring_status(p_gym uuid,p_role text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare claimant uuid:=studio_private.request_user_id();
begin
  if p_role is null or p_role not in ('gym_admin','member') or not studio_private.has_active_gym_access(p_gym,p_role)
    then raise insufficient_privilege; end if;
  return (select jsonb_build_object(
    'pending',count(*) filter(where state in ('queued','leased')),
    'review',count(*) filter(where state='review'),
    'processed',count(*) filter(where state='processed'))
    from (select e.state from studio_private.synthetic_recurring_inbox e
      join studio_private.synthetic_recurring_periods p on (p.gym_id,p.member_id,p.id)=(e.gym_id,e.member_id,e.period_id)
      join studio_private.synthetic_recurring_consents c on (c.gym_id,c.member_id,c.id)=(p.gym_id,p.member_id,p.consent_id)
      where e.gym_id=p_gym and (p_role='gym_admin' or (c.actor_id=claimant and exists(
        select from public.members m where (m.gym_id,m.id,m.user_id)=(e.gym_id,e.member_id,claimant))))
      order by e.received_at desc,e.event_id limit 1000) recent);
end $$;
create function public.read_synthetic_recurring_status(p_gym uuid,p_role text) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.read_synthetic_recurring_status($1,$2) $$;
revoke all on function studio_private.review_synthetic_recurring_event(text,uuid),studio_private.retry_synthetic_recurring_event(text,uuid),
  studio_private.read_synthetic_recurring_status(uuid,text),
  public.read_synthetic_recurring_status(uuid,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.review_synthetic_recurring_event(text,uuid),studio_private.retry_synthetic_recurring_event(text,uuid)
  to studio_synthetic_recurring_worker;
grant execute on function studio_private.read_synthetic_recurring_status(uuid,text),public.read_synthetic_recurring_status(uuid,text) to authenticated;
grant studio_synthetic_recurring_reviewer to current_user with inherit false,set true;
grant create on schema studio_private to studio_synthetic_recurring_reviewer;
alter function studio_private.review_synthetic_recurring_event(text,uuid) owner to studio_synthetic_recurring_reviewer;
alter function studio_private.retry_synthetic_recurring_event(text,uuid) owner to studio_synthetic_recurring_reviewer;
alter function studio_private.read_synthetic_recurring_status(uuid,text) owner to studio_synthetic_recurring_reviewer;
revoke create on schema studio_private from studio_synthetic_recurring_reviewer;
revoke studio_synthetic_recurring_reviewer from current_user;
