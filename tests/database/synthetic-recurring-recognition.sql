-- Run after the consent and review fixture, in the same disposable transaction.
set local role authenticated;
select pg_temp.recur_actor(3);
do $$ begin
  if public.read_synthetic_recurring_reviews(pg_temp.recur(10))#>>'{0,event_id}' is distinct from 'evt_PaidFixture'
    or public.recognize_synthetic_recurring_review(pg_temp.recur(10),'evt_PaidFixture') is distinct from 'unavailable'
    then raise exception 'Evidence without a saved term was not held'; end if;
end $$;
reset role;
savepoint wrong_snapshot;
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits,previous_id)
  select pg_temp.recur(19),gym_id,member_id,plan_id,ends_before,plan_name,duration_months,price_minor+1,currency,currency_minor_digits,id
  from public.membership_assignments where id=pg_temp.recur(16);
set local role authenticated;
select pg_temp.recur_actor(3);
do $$ begin
  if public.recognize_synthetic_recurring_review(pg_temp.recur(10),'evt_PaidFixture') is distinct from 'unavailable'
    then raise exception 'Mismatched monetary snapshot was recognized'; end if;
end $$;
rollback to savepoint wrong_snapshot;
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits,previous_id)
  select pg_temp.recur(19),gym_id,member_id,plan_id,ends_before,plan_name,duration_months,price_minor,currency,currency_minor_digits,id
  from public.membership_assignments where id=pg_temp.recur(16);
set local role authenticated;
select pg_temp.recur_actor(1);
do $$ begin
  perform public.recognize_synthetic_recurring_review(pg_temp.recur(10),'evt_PaidFixture');
  raise exception 'Member recognized an obligation';
exception when insufficient_privilege then null; end $$;
select pg_temp.recur_actor(3);
do $$ begin
  if public.recognize_synthetic_recurring_review(pg_temp.recur(10),'evt_WithdrawnFixture') is distinct from 'unavailable'
    or public.recognize_synthetic_recurring_review(pg_temp.recur(10),'evt_PaidFixture') is distinct from 'recognized'
    or public.recognize_synthetic_recurring_review(pg_temp.recur(10),'evt_PaidFixture') is distinct from 'already_recognized'
    then raise exception 'Admin recognition was unavailable, duplicated, or bypassed consent'; end if;
  begin perform public.recognize_synthetic_recurring_review(pg_temp.recur(20),'evt_PaidFixture');
    raise exception 'Admin recognized evidence outside their gym'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from studio_private.billing_obligations where gym_id=pg_temp.recur(10))<>1
    or not exists(select from studio_private.billing_obligations where (gym_id,term_id,recognized_by)=(pg_temp.recur(10),pg_temp.recur(19),pg_temp.recur(3)))
    or (select count(*) from studio_private.synthetic_recurring_recognitions where gym_id=pg_temp.recur(10))<>1
    or exists(select from public.payment_entries where gym_id=pg_temp.recur(10))
    or (select count(*) from public.membership_assignments where gym_id=pg_temp.recur(10))<>2
    or has_table_privilege('authenticated','studio_private.synthetic_recurring_recognitions','select')
    then raise exception 'Recognition changed payment or term history or skipped audit'; end if;
end $$;
