begin;
create function pg_temp.adjust_id(n int) returns uuid language sql immutable
as $$ select ('73010000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.adjust_actor(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.adjust_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.adjust_id(n),'role','authenticated','is_anonymous',false)::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
select pg_temp.adjust_id(n),'correction-'||n||'@example.test',now() from generate_series(1,3)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.adjust_id(11),'Correction fixture','correction-fixture','active'),(pg_temp.adjust_id(12),'Other correction gym','other-correction','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.adjust_id(11),pg_temp.adjust_id(1),'gym_admin','active'),(pg_temp.adjust_id(11),pg_temp.adjust_id(2),'member','active'),
  (pg_temp.adjust_id(12),pg_temp.adjust_id(3),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.adjust_id(11),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name)
  values(pg_temp.adjust_id(21),pg_temp.adjust_id(11),pg_temp.adjust_id(2),'ADJ-21','Correction member');
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.adjust_id(31),pg_temp.adjust_id(11),'Correction plan',1,1000,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  values(pg_temp.adjust_id(41),pg_temp.adjust_id(11),pg_temp.adjust_id(21),pg_temp.adjust_id(31),
    (now() at time zone 'UTC')::date-1,'Correction plan',1,1000,'USD',2);

set local role authenticated;
select pg_temp.adjust_actor(1);
do $$
declare g uuid:=pg_temp.adjust_id(11); t uuid:=pg_temp.adjust_id(41); m uuid:=pg_temp.adjust_id(21); original uuid; partial uuid; report jsonb;
begin
  if recognize_billing_obligation(g,t)<>'recognized' then raise exception 'Recognition failed'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(61),1000,'external_card','EXT-CORRECTION-PAYMENT','',null)<>'recorded'
    then raise exception 'Original payment failed'; end if;
  original:=(admin_payment_history(g,'',null,null,'all','recorded','newest',0)#>>'{entries,0,id}')::uuid;
  if record_manual_payment(g,t,pg_temp.adjust_id(62),300,null,null,'Synthetic correction',original)<>'reversed'
    then raise exception 'Partial correction failed'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(62),300,null,null,'Synthetic correction',original)<>'unchanged'
    then raise exception 'Identical partial correction was not idempotent'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(62),301,null,null,'Synthetic correction',original)<>'request_conflict'
    then raise exception 'Changed amount reused request ID'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(63),701,null,null,'Excess',original)<>'excess_correction'
    then raise exception 'Excess correction accepted'; end if;
  if payment_receipt(g,original)->>'status'<>'partially_reversed'
    or payment_receipt(g,original)->>'amount_minor'<>'1000' or payment_receipt(g,original)->>'reversed_minor'<>'300'
    or membership_term_balance(g,t)->>'outstanding_minor'<>'300'
    or jsonb_array_length(admin_payment_history(g,'',null,null,'all','partially_reversed','newest',0)->'entries')<>1
    or jsonb_array_length(admin_member_finance(g,m,1)->'entries')<>2 or jsonb_array_length(admin_term_allocations(g,t,1))<>2
    then raise exception 'Partial status or allocation arithmetic diverged'; end if;
  partial:=(payment_receipt(g,original)#>>'{corrections,0,id}')::uuid;
  if record_manual_payment(g,t,pg_temp.adjust_id(63),1,null,null,'Correct a correction',partial)<>'not_found'
    then raise exception 'Correction accepted as an original'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(63),200,null,'EXT-REFUND-01','Confirmed externally',original)<>'reversed'
    then raise exception 'Confirmed external refund record failed'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(64),1,null,'ext-refund-01','Duplicate acknowledgement',original)<>'duplicate_reference'
    then raise exception 'Reused external refund reference accepted'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(64),null,null,null,'Correct remaining amount',original)<>'reversed'
    then raise exception 'Remaining correction failed'; end if;
  if record_manual_payment(g,t,pg_temp.adjust_id(65),1,null,null,'Excess',original)<>'already_reversed'
    then raise exception 'Fully corrected receipt accepted another entry'; end if;
  report:=payment_receipt(g,original);
  if report->>'status'<>'reversed' or report->>'reversed_minor'<>'1000' or jsonb_array_length(report->'corrections')<>3
    or membership_term_balance(g,t)->>'paid_minor'<>'0' or membership_term_balance(g,t)->>'outstanding_minor'<>'1000'
    then raise exception 'Final corrections did not reconcile'; end if;
end $$;
select pg_temp.adjust_actor(2);
do $$ begin
  perform record_manual_payment(pg_temp.adjust_id(11),pg_temp.adjust_id(41),pg_temp.adjust_id(66),1,null,null,'Member write',pg_temp.adjust_id(61));
  raise exception 'Member wrote a correction';
exception when insufficient_privilege then null; end $$;
select pg_temp.adjust_actor(3);
do $$ begin
  perform record_manual_payment(pg_temp.adjust_id(11),pg_temp.adjust_id(41),pg_temp.adjust_id(67),1,null,null,'Foreign write',pg_temp.adjust_id(61));
  raise exception 'Foreign admin wrote a correction';
exception when insufficient_privilege then null; end $$;
rollback;
