begin;
create function pg_temp.recur(n int) returns uuid language sql immutable as $$
  select ('74620000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.recur_actor(n int, anonymous boolean default false) returns void language sql as $$
  select set_config('request.jwt.claim.sub',pg_temp.recur(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.recur(n),'role','authenticated','is_anonymous',anonymous)::text,true)
$$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.recur(n),'recurring-fixture-'||n||'@example.test',now() from generate_series(1,3)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.recur(10),'Recurring fixture','recurring-fixture','active'),
  (pg_temp.recur(20),'Other recurring gym','recurring-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.recur(10),pg_temp.recur(1),'member','active'),
  (pg_temp.recur(10),pg_temp.recur(2),'member','active'),
  (pg_temp.recur(10),pg_temp.recur(3),'gym_admin','active'),
  (pg_temp.recur(20),pg_temp.recur(3),'member','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.recur(10),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.recur(11),pg_temp.recur(10),pg_temp.recur(1),'REC-11','First fixture'),
  (pg_temp.recur(12),pg_temp.recur(10),pg_temp.recur(2),'REC-12','Second fixture');
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.recur(15),pg_temp.recur(10),'Monthly fixture',1,1200,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.recur(16),pg_temp.recur(10),pg_temp.recur(11),pg_temp.recur(15),
    (now() at time zone 'UTC')::date-1,'Stored monthly fixture',1,1200,'USD',2);
set local role authenticated;
select pg_temp.recur_actor(2);
do $$ begin
  if public.save_synthetic_recurring_consent(pg_temp.recur(10),pg_temp.recur(16),null,'simulation-v1') is distinct from 'unavailable'
    then raise exception 'Another member could consent to the fixture term'; end if;
end $$;
select pg_temp.recur_actor(1);
do $$
declare g uuid:=pg_temp.recur(10); t uuid:=pg_temp.recur(16); consent uuid; info jsonb;
begin
  begin perform public.save_synthetic_recurring_consent(pg_temp.recur(20),t,null,'simulation-v1');
    raise exception 'Cross-tenant consent allowed'; exception when insufficient_privilege then null; end;
  if public.save_synthetic_recurring_consent(g,t,null,'simulation-v1') is distinct from 'accepted'
    or public.save_synthetic_recurring_consent(g,t,null,'simulation-v1') is distinct from 'already_active'
    then raise exception 'Consent not saved exactly once'; end if;
  info:=public.read_synthetic_recurring_consent(g);
  if info#>>'{consent,amount_minor}' is distinct from '1200' or info#>>'{consent,currency}' is distinct from 'USD'
    then raise exception 'Terms were not snapshotted'; end if;
  consent:=(info#>>'{consent,id}')::uuid;
  if public.save_synthetic_recurring_consent(g,null,consent,null) is distinct from 'withdrawn'
    then raise exception 'Withdrawal failed'; end if;
  if public.save_synthetic_recurring_consent(g,null,consent,null) is distinct from 'stale'
    then raise exception 'Repeated withdrawal should be stale'; end if;
  if public.read_synthetic_recurring_consent(g)#>>'{consent,withdrawn_at}' is null
    then raise exception 'Withdrawal did not preserve consent history'; end if;
end $$;
select pg_temp.recur_actor(1,true);
do $$ begin
  perform public.read_synthetic_recurring_consent(pg_temp.recur(10));
  raise exception 'Anonymous Auth read consent';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if (select count(*) from studio_private.synthetic_recurring_consents where gym_id=pg_temp.recur(10))<>1
    or exists(select from public.payment_entries where gym_id=pg_temp.recur(10))
    or (select count(*) from public.membership_assignments where gym_id=pg_temp.recur(10))<>1
    or has_table_privilege('authenticated','studio_private.synthetic_recurring_consents','select')
    then raise exception 'Consent mutated billing, duplicated history, or exposed the private table'; end if;
end $$;
insert into studio_private.synthetic_recurring_periods(gym_id,member_id,consent_id,id,invoice_ref,starts_on,ends_before)
  select c.gym_id,c.member_id,c.id,pg_temp.recur(17),'in_SyntheticRenewal',t.ends_before,(t.ends_before+interval '1 month')::date
  from studio_private.synthetic_recurring_consents c join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(c.gym_id,c.member_id,c.term_id)
  where c.gym_id=pg_temp.recur(10);
set local role studio_synthetic_recurring_worker;
do $$
declare g uuid:=pg_temp.recur(10); m uuid:=pg_temp.recur(11); p uuid:=pg_temp.recur(17);
  leased jsonb; invoice text:='in_SyntheticRenewal'; id text:='evt_SyntheticRenewal'; bytes text:=repeat('a',64);
begin
  if studio_private.enqueue_synthetic_recurring_event(pg_temp.recur(20),m,p,invoice,id,'invoice.paid',bytes) is distinct from 'unknown_period'
    or studio_private.enqueue_synthetic_recurring_event(g,m,p,'in_UnknownFixture',id,'invoice.paid',bytes) is distinct from 'unknown_period'
    then raise exception 'Wrong tenant or invoice bound to a period'; end if;
  if studio_private.enqueue_synthetic_recurring_event(g,m,p,invoice,id,'invoice.paid',bytes) is distinct from 'queued'
    then raise exception 'Evidence was not queued'; end if;
  if studio_private.enqueue_synthetic_recurring_event(g,m,p,invoice,id,'invoice.paid',bytes) is distinct from 'duplicate'
    or studio_private.enqueue_synthetic_recurring_event(g,m,p,invoice,id,'invoice.paid',repeat('b',64)) is distinct from 'conflict'
    then raise exception 'Event replay changed queued evidence'; end if;
  leased:=studio_private.claim_synthetic_recurring_event();
  if leased->>'event_id' is distinct from id or leased->>'attempts' is distinct from '1'
    then raise exception 'First lease failed'; end if;
  if studio_private.claim_synthetic_recurring_event() is not null
    or studio_private.retry_synthetic_recurring_event(id,pg_temp.recur(99))
    then raise exception 'Lease was not exclusive'; end if;
  if not studio_private.retry_synthetic_recurring_event(id,(leased->>'lease_id')::uuid)
    then raise exception 'Retry was not scheduled'; end if;
end $$;
reset role;
update studio_private.synthetic_recurring_inbox set ready_at=clock_timestamp()-interval '1 second',attempts=3 where event_id='evt_SyntheticRenewal';
set local role studio_synthetic_recurring_worker;
do $$
declare leased jsonb:=studio_private.claim_synthetic_recurring_event();
begin
  if leased->>'attempts' is distinct from '4' or not studio_private.retry_synthetic_recurring_event(
    leased->>'event_id',(leased->>'lease_id')::uuid) then raise exception 'Final lease failed'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select from studio_private.synthetic_recurring_inbox where event_id='evt_SyntheticRenewal'
    and state='review' and reason='retry_exhausted' and processed_at is not null and lease_id is null)
    or has_table_privilege('studio_synthetic_recurring_worker','studio_private.synthetic_recurring_inbox','select')
    or has_table_privilege('authenticated','studio_private.synthetic_recurring_inbox','select')
    or has_function_privilege('authenticated','studio_private.claim_synthetic_recurring_event()','execute')
    or has_function_privilege('studio_synthetic_recurring_worker','studio_private.finish_synthetic_recurring_event(text,uuid,text)','execute')
    then raise exception 'Inbox state or privilege boundary failed'; end if;
end $$;
set local role studio_synthetic_recurring_worker;
do $$
declare lease jsonb;
begin
  if studio_private.enqueue_synthetic_recurring_event(pg_temp.recur(10),pg_temp.recur(11),pg_temp.recur(17),
    'in_SyntheticRenewal','evt_WithdrawnFixture','invoice.paid',repeat('c',64)) is distinct from 'queued'
    then raise exception 'Withdrawn fixture did not queue'; end if;
  lease:=studio_private.claim_synthetic_recurring_event();
  perform set_config('studio.fixture.lease',lease->>'lease_id',true);
end $$;
reset role;
update studio_private.synthetic_recurring_inbox set ready_at=clock_timestamp()-interval '1 second'
  where event_id='evt_WithdrawnFixture';
set local role studio_synthetic_recurring_worker;
do $$
declare lease jsonb;
begin
  if studio_private.review_synthetic_recurring_event('evt_WithdrawnFixture',current_setting('studio.fixture.lease')::uuid)
    is distinct from 'stale' then raise exception 'Expired lease could still process evidence'; end if;
  lease:=studio_private.claim_synthetic_recurring_event();
  if lease->>'attempts' is distinct from '2' or lease->>'lease_id'=current_setting('studio.fixture.lease')
    then raise exception 'A new worker could not recover the expired lease'; end if;
  if studio_private.review_synthetic_recurring_event(lease->>'event_id',(lease->>'lease_id')::uuid) is distinct from 'review'
    then raise exception 'Withdrawn consent did not stop processing'; end if;
  if studio_private.review_synthetic_recurring_event(lease->>'event_id',(lease->>'lease_id')::uuid) is distinct from 'stale'
    then raise exception 'Finished lease could be reused'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select from studio_private.synthetic_recurring_inbox where event_id='evt_WithdrawnFixture'
    and state='review' and reason='withdrawn_consent')
    or exists(select from public.payment_entries where gym_id=pg_temp.recur(10))
    or (select count(*) from public.membership_assignments where gym_id=pg_temp.recur(10))<>1
    or has_function_privilege('authenticated','studio_private.review_synthetic_recurring_event(text,uuid)','execute')
    then raise exception 'The review operation crossed its write or execution boundary'; end if;
end $$;
set local role authenticated;
select pg_temp.recur_actor(1);
do $$ begin
  if public.save_synthetic_recurring_consent(pg_temp.recur(10),pg_temp.recur(16),null,'simulation-v1') is distinct from 'accepted'
    then raise exception 'Active review fixture could not record separate new consent'; end if;
end $$;
reset role;
insert into studio_private.synthetic_recurring_periods(gym_id,member_id,consent_id,id,invoice_ref,starts_on,ends_before)
  select c.gym_id,c.member_id,c.id,pg_temp.recur(18),'in_ActiveFixture',t.ends_before,(t.ends_before+interval '1 month')::date
  from studio_private.synthetic_recurring_consents c join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(c.gym_id,c.member_id,c.term_id)
  where c.gym_id=pg_temp.recur(10) and c.withdrawn_at is null;
set local role studio_synthetic_recurring_worker;
do $$
declare lease jsonb; g uuid:=pg_temp.recur(10); m uuid:=pg_temp.recur(11); p uuid:=pg_temp.recur(18);
begin
  if studio_private.enqueue_synthetic_recurring_event(g,m,p,'in_ActiveFixture','evt_VoidedFixture','invoice.voided',repeat('d',64))
    is distinct from 'queued' then raise exception 'Voided fixture was not queued'; end if;
  lease:=studio_private.claim_synthetic_recurring_event();
  if studio_private.review_synthetic_recurring_event(lease->>'event_id',(lease->>'lease_id')::uuid) is distinct from 'processed'
    then raise exception 'Non-financial evidence was not processed'; end if;
  if studio_private.enqueue_synthetic_recurring_event(g,m,p,'in_ActiveFixture','evt_PaidFixture','invoice.paid',repeat('e',64))
    is distinct from 'queued' then raise exception 'Late paid fixture was not queued'; end if;
  lease:=studio_private.claim_synthetic_recurring_event();
  if studio_private.review_synthetic_recurring_event(lease->>'event_id',(lease->>'lease_id')::uuid) is distinct from 'review'
    then raise exception 'Late paid evidence was not held for recognition'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select from studio_private.synthetic_recurring_inbox where event_id='evt_PaidFixture'
    and state='review' and reason='ledger_approval_required')
    or exists(select from studio_private.billing_obligations where gym_id=pg_temp.recur(10))
    or exists(select from public.payment_entries where gym_id=pg_temp.recur(10))
    or (select count(*) from public.membership_assignments where gym_id=pg_temp.recur(10))<>1
    then raise exception 'Reordered evidence affected financial or membership history'; end if;
end $$;
set local role authenticated;
select pg_temp.recur_actor(1);
do $$ begin
  if public.read_synthetic_recurring_status(pg_temp.recur(10),'member')->>'review' is distinct from '3'
    or public.read_synthetic_recurring_status(pg_temp.recur(10),'member')->>'processed' is distinct from '1'
    then raise exception 'Member review status is missing'; end if;
  begin perform public.read_synthetic_recurring_status(pg_temp.recur(10),'gym_admin');
    raise exception 'Member accessed admin review status'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.recur_actor(2);
do $$ begin
  if public.read_synthetic_recurring_status(pg_temp.recur(10),'member')->>'review' is distinct from '0'
    then raise exception 'Another member could see private review status'; end if;
end $$;
select pg_temp.recur_actor(3);
do $$ begin
  if public.read_synthetic_recurring_status(pg_temp.recur(10),'gym_admin')->>'review' is distinct from '3'
    or public.read_synthetic_recurring_status(pg_temp.recur(20),'member')->>'review' is distinct from '0'
    then raise exception 'Admin evidence counts crossed tenant scope'; end if;
  begin perform public.read_synthetic_recurring_status(pg_temp.recur(20),'gym_admin');
    raise exception 'Admin accessed evidence in another gym'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.recur_actor(1,true);
do $$ begin
  perform public.read_synthetic_recurring_status(pg_temp.recur(10),'member');
  raise exception 'Anonymous Auth accessed recurring evidence status';
exception when insufficient_privilege then null; end $$;
reset role;
rollback;
