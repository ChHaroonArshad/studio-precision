begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.pid(g int,n int) returns uuid language sql immutable as $$
  select ('71400'||g::text||'00-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.actor(g int,n int,extra jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.pid(g,n)::text,true);
  perform set_config('request.jwt.claims',(jsonb_build_object('sub',pg_temp.pid(g,n),'role','authenticated','is_anonymous',false,
    'user_metadata',jsonb_build_object('role','gym_admin'))||extra)::text,true);
  return auth.uid();
end
$$;
create function pg_temp.attempt(n int) returns uuid language sql as $$
  select nullif(current_setting('qa.payment_'||n,true),'')::uuid
$$;

insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.pid(g,n),'payments-'||g||'-'||n||'@example.test',now()
  from generate_series(1,2) g cross join generate_series(1,4) n;
insert into public.gyms(id,name,slug,status)
  select pg_temp.pid(g,10),'Payment gym '||g,'qa-payment-gym-'||g,'active' from generate_series(1,2) g;
insert into public.gym_members(gym_id,user_id,role,status)
  select pg_temp.pid(g,10),pg_temp.pid(g,n),role,'active' from generate_series(1,2) g
  cross join (values(1,'gym_admin'),(2,'trainer'),(3,'member'),(4,'member')) p(n,role);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  select pg_temp.pid(g,10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]' from generate_series(1,2) g;
insert into public.members(id,gym_id,user_id,member_number,full_name)
  select pg_temp.pid(g,30+n),pg_temp.pid(g,10),pg_temp.pid(g,n),'M-'||n,'Payment Member '||g||'-'||n
  from generate_series(1,2) g cross join (values(3),(4)) p(n);
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.pid(g,40),pg_temp.pid(g,10),'Monthly '||g,1,200000,'PKR',2 from generate_series(1,2) g;
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.pid(g,40+n),pg_temp.pid(g,10),pg_temp.pid(g,30+n),pg_temp.pid(g,40),
    (now() at time zone 'Asia/Karachi')::date-3,'Monthly '||g,1,200000,'PKR',2
  from generate_series(1,2) g cross join (values(3),(4)) p(n);
insert into studio_private.billing_obligations(gym_id,member_id,term_id,recognized_on,recognized_by,source)
  select pg_temp.pid(g,10),pg_temp.pid(g,30+n),pg_temp.pid(g,40+n),(now() at time zone 'Asia/Karachi')::date-3,
    pg_temp.pid(g,1),'admin_confirmation'
  from generate_series(1,2) g cross join (values(3),(4)) p(n);
insert into studio_private.payment_connections(gym_id,provider,merchant_ref,status)
  values(pg_temp.pid(1,10),'simulator','qa-merchant-a','sandbox');
insert into public.payment_entries(gym_id,member_id,obligation_id,request_id,receipt_number,amount_minor,method,memo,recorded_by,recorded_on,timezone)
  values(pg_temp.pid(1,10),pg_temp.pid(1,33),pg_temp.pid(1,43),pg_temp.pid(1,90),1,25000,'cash','',
    pg_temp.pid(1,1),(now() at time zone 'Asia/Karachi')::date,'Asia/Karachi');

-- The fixture runner needs inbox execution. This grant is rolled back with the fixture.
grant studio_online_ingest to current_user with inherit true,set false;
select ok(not has_function_privilege('authenticated','studio_private.apply_payment_event(text,text,text,text,text,bigint,text)','execute'),'customer cannot ingest settlement');
select ok(not has_function_privilege('service_role','studio_private.apply_payment_event(text,text,text,text,text,bigint,text)','execute'),'service role has no inbox permission');
select ok(has_function_privilege('studio_online_ingest','studio_private.apply_payment_event(text,text,text,text,text,bigint,text)','execute'),'restricted delivery role has the inbox permission');
select ok(not has_any_column_privilege('studio_online_ingest','public.payment_entries','SELECT,INSERT,UPDATE')
  and not has_table_privilege('studio_online_ingest','public.payment_entries','DELETE'),'ingest credential cannot write or read the ledger directly');
select ok(not pg_has_role('studio_online_ingest','studio_online_operator','MEMBER'),'ingest role cannot assume owner role');
select ok(not has_schema_privilege('studio_online_operator','studio_private','CREATE'),'restricted function owner cannot create arbitrary functions');
select is((select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='studio_private' and c.relname in ('payment_connections','checkout_attempts','online_transactions',
  'verified_payment_events','online_refunds','online_subscription_preferences') and c.relrowsecurity),6::bigint,'all metadata tables enable RLS');

set local role anon;
select throws_ok($$select public.read_online_payments(null,null,null,null,null,0)$$,'42501',null,'API guest cannot use the workspace');
reset role;
set local role authenticated;
select is(pg_temp.actor(1,3),pg_temp.pid(1,3),'Gym A Member identity');
select throws_ok($$select public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,44),gen_random_uuid())$$,'42501',null,'Member cannot pay a peer obligation');
select throws_ok($$select public.start_checkout(pg_temp.pid(2,10),pg_temp.pid(2,43),gen_random_uuid())$$,'42501',null,'Member cannot check out in another gym');
select throws_ok($$select public.request_online_refund(pg_temp.pid(1,10),gen_random_uuid())$$,'42501',null,'forged role metadata cannot confer refund access');
select throws_ok($$insert into public.payment_entries(gym_id) values(pg_temp.pid(1,10))$$,'42501',null,'Member cannot submit ledger data directly');
select ok(public.set_online_preference(pg_temp.pid(1,10),true),'Member independently chooses a renewal review date');
select is(public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)#>>'{preference,opted_in}','true','review preference saved');
select ok(public.set_online_preference(pg_temp.pid(1,10),false),'Member can cancel the preference');
select ok(set_config('qa.payment_1',public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,43),pg_temp.pid(1,95))::text,true) is not null,'starts checkout using recognized term and configured merchant');
select is(public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,43),pg_temp.pid(1,95)),pg_temp.attempt(1),'same request returns existing attempt');
select is(public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,43),pg_temp.pid(1,96)),pg_temp.attempt(1),'different request reuses open checkout');
select is(public.simulator_payment_details(pg_temp.pid(1,10),pg_temp.attempt(1),false)->>'amount','175000','exact outstanding amount after partial cash payment');
select is(jsonb_array_length(public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)->'attempts'),1,'only one attempt visible');
select is(public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)#>>'{attempts,0,provider_transaction}',null,'provider trace is staff-only');
select is(pg_temp.actor(1,4),pg_temp.pid(1,4),'other Member identity');
select is(jsonb_array_length(public.read_online_payments(pg_temp.pid(1,10),pg_temp.attempt(1),null,null,null,0)->'attempts'),0,'peer attempt unavailable by ID');
select is(public.simulator_payment_details(pg_temp.pid(1,10),pg_temp.attempt(1),false),null,'peer cannot obtain an event envelope');
select is(pg_temp.actor(2,3),pg_temp.pid(2,3),'Gym B Member identity');
select is(public.start_checkout(pg_temp.pid(2,10),pg_temp.pid(2,43),gen_random_uuid()),null,'checkout fails closed without merchant configuration');
select is(pg_temp.actor(1,2),pg_temp.pid(1,2),'Trainer identity');
select throws_ok($$select public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)$$,'42501',null,'Trainer cannot read payments');
select throws_ok($$select public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,43),gen_random_uuid())$$,'42501',null,'Trainer cannot start checkout');
select is(pg_temp.actor(2,1),pg_temp.pid(2,1),'Gym B Admin identity');
select throws_ok($$select public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)$$,'42501',null,'Gym B Admin cannot see Gym A payments');
select is(pg_temp.actor(1,1),pg_temp.pid(1,1),'Gym A Admin identity');
select throws_ok($$select public.record_manual_payment(pg_temp.pid(1,10),pg_temp.pid(1,43),gen_random_uuid(),1,'cash',null,'',null)$$,
  '55000',null,'active checkout reserves the balance against a second manual collection');
reset role;

-- Native race tests call the same function as the restricted delivery role.
select is(studio_private.apply_payment_event('simulator','wrong-merchant',pg_temp.attempt(1)::text,'test-bad-merchant','settled',175000,'PKR'),'unknown','an otherwise valid transaction cannot cross merchants');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-bad-amount','settled',175001,'PKR'),'mismatch','rejects edited amount');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-bad-currency','settled',175000,'USD'),'mismatch','rejects wrong currency');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-auth','authorized',175000,'PKR'),'updated','authorization does not settle');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-pending','pending',175000,'PKR'),'ignored','older pending notice does not regress authorization');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-settlement','settled',175000,'PKR'),'settled','verified event posts settlement');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-settlement','settled',175000,'PKR'),'duplicate','durable event replay is idempotent');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-second-settlement','settled',175000,'PKR'),'ignored','same successful payment with a new event id is idempotent');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-late-failure','failed',175000,'PKR'),'ignored','late failure cannot unpost settled payment');
select is((select count(*) from public.payment_entries where method='online'),1::bigint,'one settlement in the existing ledger');
select is((select count(*) from studio_private.verified_payment_events),5::bigint,'only authentic, matching, distinct notices are stored');
select ok((select recorded_on=(recorded_at at time zone 'Asia/Karachi')::date from public.payment_entries where method='online'),'receipt date uses stored gym timezone');
set local role authenticated;
select is(pg_temp.actor(1,3),pg_temp.pid(1,3),'Member receipt identity');
select is(public.billing_workspace(pg_temp.pid(1,10),'balances','')#>>'{obligations,0,outstanding_minor}','0','online payment settles remaining balance');
select is(public.payment_receipt(pg_temp.pid(1,10),(public.read_online_payments(pg_temp.pid(1,10),pg_temp.attempt(1),null,null,null,0)#>>'{attempts,0,receipt_id}')::uuid)->>'method','online','Member can open their verified receipt');
select is(pg_temp.actor(1,1),pg_temp.pid(1,1),'Gym A Admin refund identity');
select is(public.gym_report(pg_temp.pid(1,10))#>>'{money,0,gross}','200000','report gross combines cash and online');
select throws_ok($$select public.record_manual_payment(pg_temp.pid(1,10),pg_temp.pid(1,43),gen_random_uuid(),null,null,null,'invalid offline reversal',
  (public.read_online_payments(pg_temp.pid(1,10),pg_temp.attempt(1),null,null,null,0)#>>'{attempts,0,receipt_id}')::uuid)$$,
  '55000',null,'offline reversal cannot reverse an online receipt');
select ok(public.request_online_refund(pg_temp.pid(1,10),pg_temp.attempt(1)),'Admin queues full refund without posting money');
select ok(public.request_online_refund(pg_temp.pid(1,10),pg_temp.attempt(1)),'repeat refund request reuses the queue row');
reset role;
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-dispute','disputed',175000,'PKR'),'review','verified dispute goes to reconciliation');
select is((select count(*) from public.payment_entries where method='online'),1::bigint,'a dispute notice alone has no ledger value');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-refund','refunded',175000,'PKR'),'refunded','verified refund posts one linked reversal');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(1)::text,'test-refund-again','refunded',175000,'PKR'),'ignored','second refund cannot post another reversal');
select is((select count(*) from public.payment_entries where method='online' and reversal_of is not null),1::bigint,'one immutable refund entry');
set local role authenticated;
select is(pg_temp.actor(1,1),pg_temp.pid(1,1),'Gym A Admin report identity');
select is(public.gym_report(pg_temp.pid(1,10))#>>'{money,0,net}','25000','net collections retain the historical cashier entry');
select is(public.gym_report(pg_temp.pid(1,10))#>>'{money,0,outstanding}','375000','Gym A report includes both obligations and excludes Gym B');
select is(pg_temp.actor(1,3,'{"amr":[{"method":"recovery","timestamp":1}]}'),pg_temp.pid(1,3),'recovery has an Auth subject');
select throws_ok($$select public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,43),gen_random_uuid())$$,'42501',null,'recovery session cannot start checkout');
select is(pg_temp.actor(1,3,'{"is_anonymous":true}'),pg_temp.pid(1,3),'anonymous Auth has an Auth subject');
select throws_ok($$select public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)$$,'42501',null,'anonymous Auth cannot read');
select is(pg_temp.actor(1,3),pg_temp.pid(1,3),'permanent Member identity restored for test');
select is(public.billing_workspace(pg_temp.pid(1,10),'balances','')#>>'{obligations,0,outstanding_minor}','175000','refund restores only the member’s outstanding amount');
select ok(set_config('qa.payment_2',public.start_checkout(pg_temp.pid(1,10),pg_temp.pid(1,43),gen_random_uuid())::text,true) is not null,
  'refunded term can start a new attempt');
reset role;
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(2)::text,'test-early-refund','refunded',175000,'PKR'),'review','refund before settlement requires reconciliation');
select is(studio_private.apply_payment_event('simulator','qa-merchant-a',pg_temp.attempt(2)::text,'test-late-settlement','settled',175000,'PKR'),'review','late settlement cannot create a falsely paid balance');
select is((select count(*) from public.payment_entries where method='online'),2::bigint,'out-of-order exceptions add no ledger entries');
update public.gym_members set status='revoked' where gym_id=pg_temp.pid(1,10) and user_id=pg_temp.pid(1,3);
set local role authenticated;
select throws_ok($$select public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)$$,'42501',null,'revoked Member loses payment history access');
reset role;
update public.gyms set status='suspended' where id=pg_temp.pid(1,10);
set local role authenticated;
select is(pg_temp.actor(1,1),pg_temp.pid(1,1),'Admin identity remains signed in after gym suspension');
select throws_ok($$select public.read_online_payments(pg_temp.pid(1,10),null,null,null,null,0)$$,'42501',null,'suspended gym Admin cannot see payment activity');
reset role;
select * from finish();
rollback;
