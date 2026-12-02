begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.bid(n integer) returns uuid language sql immutable
as $$select ('82300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
create function pg_temp.bill_actor(n integer, anonymous boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.bid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.bid(n),'role','authenticated','is_anonymous',anonymous)::text,true);
  return auth.uid();
end $$;
create function pg_temp.bill_val(key text) returns uuid language sql
as $$select current_setting('billing_test.'||key)::uuid$$;

insert into auth.users(id,email) select pg_temp.bid(n),'billing-'||n||'@example.test' from generate_series(1,6) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.bid(10),'Billing A','billing-test-a','active'),(pg_temp.bid(20),'Billing B','billing-test-b','active');
insert into public.gym_members(gym_id,user_id,role,status)
select pg_temp.bid(g),pg_temp.bid(u),role,'active' from (values
  (10,1,'gym_admin'),(10,2,'member'),(10,3,'member'),(10,4,'trainer'),(20,5,'gym_admin'),(20,6,'member')) f(g,u,role);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.bid(10),'Pacific/Kiritimati','USD','[null,null,null,null,null,null,null]'),
  (pg_temp.bid(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,full_name,member_number)
select pg_temp.bid(m),pg_temp.bid(g),pg_temp.bid(u),name,'B-'||m
from (values (12,10,2,'Avery Hill'),(13,10,3,'Casey Park'),(26,20,6,'Other Tenant')) f(m,g,u,name);
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits) values
  (pg_temp.bid(30),pg_temp.bid(10),'Studio plan',1,999,'USD',2),
  (pg_temp.bid(31),pg_temp.bid(20),'Other plan',1,1000,'USD',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits) values
  (pg_temp.bid(42),pg_temp.bid(10),pg_temp.bid(12),pg_temp.bid(30),'2025-01-01','Studio snapshot',1,999,'USD',2),
  (pg_temp.bid(43),pg_temp.bid(10),pg_temp.bid(13),pg_temp.bid(30),'2025-01-01','Other snapshot',1,999,'USD',2),
  (pg_temp.bid(46),pg_temp.bid(20),pg_temp.bid(26),pg_temp.bid(31),'2025-01-01','Foreign snapshot',1,1000,'USD',2);

select ok((select relrowsecurity from pg_class where oid='public.payment_entries'::regclass)
  and not has_any_column_privilege('authenticated','public.payment_entries','SELECT,INSERT,UPDATE')
  and not has_any_column_privilege('studio_payment_operator','public.payment_entries','UPDATE')
  and not has_table_privilege('studio_payment_operator','public.payment_entries','DELETE')
  and not pg_has_role('authenticated','studio_payment_operator','MEMBER'),'ledger is append-only and scoped to RPC callers');
set local role authenticated;
select is(pg_temp.bill_actor(1),pg_temp.bid(1),'Admin identity verified');
select is(jsonb_array_length(public.billing_workspace(pg_temp.bid(10),'balances','')->'obligations'),0,'legacy terms do not create balances');
select is(jsonb_array_length(public.billing_workspace(pg_temp.bid(10),'unbilled','')->'obligations'),2,'only own legacy terms are available for review');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),100,'cash',null,'',null),'recognition_required','cannot record a payment before recognition');
select is(public.recognize_billing_obligation(pg_temp.bid(10),pg_temp.bid(46)),'not_found','cross-gym terms cannot be recognized');
select is(public.recognize_billing_obligation(pg_temp.bid(10),pg_temp.bid(42)),'recognized','explicit admin confirmation recognizes the saved term');
select is(public.recognize_billing_obligation(pg_temp.bid(10),pg_temp.bid(42)),'already_recognized','confirmation is idempotent');
select is(public.recognize_billing_obligation(pg_temp.bid(10),pg_temp.bid(43)),'recognized','separate term can be confirmed');
select is(public.billing_workspace(pg_temp.bid(10),'balances','aVeRY')->'obligations'->0->>'outstanding_minor','999','original price defines amount due');
select is(jsonb_array_length(public.billing_workspace(pg_temp.bid(10),'balances','B-13')->'obligations'),1,'member number filter finds exact matching fixture');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),0,'cash',null,'',null),'invalid','zero amounts denied');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),-100,'cash',null,'',null),
  'invalid','negative amounts denied');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),9223372036854775807,'cash',null,'',null),
  'invalid','oversized bigint amounts are rejected before ledger arithmetic');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),100,'bank_transfer',null,'',null),'invalid','bank transfer requires a reference');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(46),pg_temp.bid(101),100,'cash',null,'',null),'not_found','foreign obligation cannot be paid');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),333,'cash',null,'Internal till note',null),'recorded','first partial payment');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),333,'cash',null,'Internal till note',null),'unchanged','identical payment retry is idempotent');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(101),334,'cash',null,'Internal till note',null),'request_conflict','changed retry cannot rewrite a record');
select is(public.billing_workspace(pg_temp.bid(10),'balances','Avery')->'obligations'->0->>'outstanding_minor','666','partial balance uses exact minor units');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(102),667,'cash',null,'',null),'overpayment','one minor unit over outstanding is refused');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(102),666,'bank_transfer','QA-TRANSFER','',null),'recorded','second payment settles remaining balance');
select is(public.billing_workspace(pg_temp.bid(10),'balances','Avery')->'obligations'->0->>'outstanding_minor','0','paid amount exactly matches term price');
select set_config('billing_test.payment',public.billing_workspace(pg_temp.bid(10),'ledger','Avery')->'entries'->1->>'id',true) is not null;
select is(public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))->>'receipt_number','1','first receipt number persisted');
select is(public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))->>'recorded_on',
  ((statement_timestamp() at time zone 'Pacific/Kiritimati')::date)::text,'receipt date follows gym timezone');
select is(public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))->>'memo','Internal till note','Admin can read internal reason');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(103),null,null,null,'Till entry corrected',pg_temp.bill_val('payment')),
  'reversed','reversal appends an equal linked record');
select is(public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(104),null,null,null,'Second correction',pg_temp.bill_val('payment')),
  'already_reversed','no second full reversal');
select is(public.billing_workspace(pg_temp.bid(10),'balances','Avery')->'obligations'->0->>'outstanding_minor','333','reversal reopens exact prior balance');
select is(public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))->>'amount_minor','333','original receipt amount remains unchanged');
select is(jsonb_array_length(public.billing_workspace(pg_temp.bid(10),'ledger','Avery','2020-01-01','2020-01-02')->'entries'),0,'date filter excludes unmatched entries');
select throws_ok($$update public.payment_entries set amount_minor=1$$,'42501',null,'raw financial edits blocked');
select throws_ok($$delete from public.payment_entries$$,'42501',null,'history deletion blocked');

select is(pg_temp.bill_actor(2),pg_temp.bid(2),'Owner identity verified');
select is(jsonb_array_length(public.billing_workspace(pg_temp.bid(10),'balances','')->'obligations'),1,'own term only');
select is(jsonb_array_length(public.billing_workspace(pg_temp.bid(10),'ledger','')->'entries'),3,'owner sees all own receipt and reversal events');
select is(public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))->'memo','null'::jsonb,'owner cannot read private staff note');
select throws_ok($$select public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(200),100,'cash',null,'',null)$$,
  '42501',null,'Member cannot create a payment');
select is(pg_temp.bill_actor(3),pg_temp.bid(3),'Other Member identity verified');
select throws_ok($$select public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))$$,'42501',null,'another member receipt denied');
select is(public.billing_workspace(pg_temp.bid(10),'ledger','')->'entries','[]'::jsonb,'other Member has no payment history');
select is(pg_temp.bill_actor(4),pg_temp.bid(4),'Trainer identity verified');
select throws_ok($$select public.billing_workspace(pg_temp.bid(10),'ledger','')$$,'42501',null,'Trainer cannot read billing');
select is(pg_temp.bill_actor(5),pg_temp.bid(5),'Foreign Admin identity verified');
select throws_ok($$select public.payment_receipt(pg_temp.bid(10),pg_temp.bill_val('payment'))$$,'42501',null,'cross-gym receipt denied');
select is(pg_temp.bill_actor(2,true),pg_temp.bid(2),'Anonymous Auth session still has a user identity');
select throws_ok($$select public.billing_workspace(pg_temp.bid(10),'ledger','')$$,'42501',null,'anonymous Auth has no financial access');
reset role;
update public.gym_members set status='revoked' where gym_id=pg_temp.bid(10) and user_id=pg_temp.bid(2);
set local role authenticated;
select is(pg_temp.bill_actor(2),pg_temp.bid(2),'Revoked Member claim persisted');
select throws_ok($$select public.billing_workspace(pg_temp.bid(10),'ledger','')$$,'42501',null,'revoked Member loses read access');
reset role;
update public.gyms set status='suspended' where id=pg_temp.bid(10);
set local role authenticated;
select is(pg_temp.bill_actor(1),pg_temp.bid(1),'Suspended gym Admin claims verified');
select throws_ok($$select public.record_manual_payment(pg_temp.bid(10),pg_temp.bid(42),pg_temp.bid(200),100,'cash',null,'',null)$$,
  '42501',null,'suspension denies payment recording');
set local role anon;
select throws_ok($$select public.billing_workspace(pg_temp.bid(10),'ledger','')$$,'42501',null,'signed-out access denied');
reset role;
select * from finish();
rollback;
