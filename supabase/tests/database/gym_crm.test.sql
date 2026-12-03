begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.crm_id(n integer) returns uuid language sql immutable as $$
  select ('72000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.crm_actor(n integer,anonymous boolean default false,recovery boolean default false)
returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.crm_id(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.crm_id(n),'role','authenticated',
    'is_anonymous',anonymous,'amr',case when recovery then '["recovery"]'::jsonb else '["password"]'::jsonb end)::text,true);
  return auth.uid();
end $$;
create function pg_temp.crm_key(k text) returns uuid language sql stable as $$ select current_setting('test.crm_'||k)::uuid $$;
create function pg_temp.crm_create(name text,email text default '') returns jsonb language sql immutable as $$
  select jsonb_build_object('name',name,'source','walk_in','email',email,'phone','','interests','','staff','','note','','code','')
$$;
create function pg_temp.crm_send(req integer,kind text,p jsonb,k text default null,revision integer default null,g integer default 10)
returns jsonb language sql as $$
  select public.crm_write(pg_temp.crm_id(g),pg_temp.crm_key(k),revision,pg_temp.crm_id(req),kind,p)
$$;
create function pg_temp.crm_read(v text default 'pipeline',k text default null,g integer default 10)
returns jsonb language sql as $$
  select public.crm_board(pg_temp.crm_id(g),v,pg_temp.crm_key(k),'','',0)
$$;

insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.crm_id(n),'crm-test-'||n||'@example.test',now() from generate_series(1,7) n;
insert into public.profiles(id,full_name) select pg_temp.crm_id(n),'Synthetic staff '||n from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.crm_id(10),'CRM synthetic A','crm-synthetic-a','active'),(pg_temp.crm_id(20),'CRM synthetic B','crm-synthetic-b','active');
insert into public.gym_members(gym_id,user_id,role,status) select pg_temp.crm_id(g),pg_temp.crm_id(u),r,s from (values
  (10,1,'gym_admin','active'),(10,2,'gym_admin','active'),(10,3,'trainer','active'),(10,4,'member','active'),
  (20,5,'gym_admin','active'),(20,6,'member','active'),(10,7,'gym_admin','revoked')
) f(g,u,r,s);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.crm_id(10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]'),
  (pg_temp.crm_id(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.crm_id(14),pg_temp.crm_id(10),pg_temp.crm_id(4),'CRM-REF','Synthetic Referrer'),
  (pg_temp.crm_id(15),pg_temp.crm_id(10),null,'CRM-EXIST','Synthetic Existing'),
  (pg_temp.crm_id(26),pg_temp.crm_id(20),pg_temp.crm_id(6),'CRM-FOREIGN','Synthetic Foreign Member');

select is((select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='studio_private' and c.relkind='r' and c.relname like 'crm_%' and c.relrowsecurity),8::bigint,'RLS enabled on all CRM tables');
select ok(not has_table_privilege('authenticated','studio_private.crm_leads','select'),'contact data has no direct reads');
select ok(not has_table_privilege('authenticated','studio_private.crm_activity','insert'),'ordinary calls cannot forge activity');
select ok(not has_table_privilege('authenticated','studio_private.crm_points','select'),'points use authorized aggregate reads');
select ok(not has_table_privilege('studio_crm_operator','studio_private.crm_points','update'),'points are append-only');
select ok(not has_table_privilege('studio_crm_operator','studio_private.crm_activity','delete'),'timeline cannot be removed');
select ok(not has_column_privilege('studio_crm_operator','studio_private.crm_leads','gym_id','update'),'lead tenant cannot be changed');
select ok(not has_column_privilege('studio_crm_operator','public.members','user_id','insert'),'conversion cannot forge an identity');
select ok(not has_function_privilege('anon','public.crm_board(uuid,text,uuid,text,text,integer)','execute'),'signed-out access denied');
select ok(not has_function_privilege('service_role','public.crm_write(uuid,uuid,integer,uuid,text,jsonb)','execute'),'no service role workflow');
select ok(not (select rolcanlogin or rolbypassrls from pg_roles where rolname='studio_crm_operator'),'restricted operator cannot log in or bypass RLS');

set local role authenticated;
select is(pg_temp.crm_actor(5),pg_temp.crm_id(5),'verify Gym B identity');
select set_config('test.crm_foreign',pg_temp.crm_send(200,'lead_create',pg_temp.crm_create('Foreign enquiry','foreign@example.test'),null,null,20)->>'id',true);
select is(pg_temp.crm_read('detail','foreign',20)#>>'{data,lead,email}','foreign@example.test','Gym B can read its own contact');
select is(pg_temp.crm_actor(1),pg_temp.crm_id(1),'verify Gym A identity');
select is(pg_temp.crm_read('detail','foreign'),null,'Gym A cannot read a Gym B lead UUID');
select throws_ok($$select pg_temp.crm_read('pipeline',null,20)$$,'42501',null,'cross-gym pipeline denied');
select throws_ok($$select pg_temp.crm_send(201,'lead_note','{"note":"forged"}','foreign',1)$$,'42501',null,'cross-gym lead mutation denied');
select is(pg_temp.crm_send(202,'lead_create',pg_temp.crm_create('Invalid staff')||jsonb_build_object('staff',pg_temp.crm_id(5)))->>'status','staff_unavailable','foreign staff denied');
select is(pg_temp.crm_send(203,'lead_create',pg_temp.crm_create('Revoked staff')||jsonb_build_object('staff',pg_temp.crm_id(7)))->>'status','staff_unavailable','revoked staff denied');
select throws_ok($$select pg_temp.crm_send(204,'lead_create',pg_temp.crm_create('Invalid contact')||'{"phone":"555"}')$$,'22023',null,'unvalidated phone denied at RPC');
select throws_ok($$select pg_temp.crm_send(205,'lead_create',pg_temp.crm_create('Invalid tenant')||'{"gym_id":"false"}')$$,'22023',null,'privileged body fields denied');
select set_config('test.crm_program',pg_temp.crm_send(206,'program_create','{"title":"Synthetic referral program"}')->>'id',true);
select is(pg_temp.crm_send(207,'code_create',jsonb_build_object('id',pg_temp.crm_key('program')::text,'number','CRM-FOREIGN'))->>'status','referral_invalid','foreign member cannot obtain a code');
select is(pg_temp.crm_send(208,'code_create',jsonb_build_object('id',pg_temp.crm_key('program')::text,'number','crm-ref'))->>'status','saved','eligible local referral code issued');
select set_config('test.crm_code',pg_temp.crm_read('codes')#>>'{data,0,code}',true);
select matches(current_setting('test.crm_code'),'^[A-F0-9]{16}$','code is generated by PostgreSQL');
select is(pg_temp.crm_send(209,'code_create',jsonb_build_object('id',pg_temp.crm_key('program')::text,'number','CRM-REF'))->>'status','saved','same program and referrer reuse their code');
select is(jsonb_array_length(pg_temp.crm_read('codes')->'data'),1,'repeat code generation stays single');
select is(pg_temp.crm_send(210,'lead_create',pg_temp.crm_create('Synthetic Referrer')||jsonb_build_object('code',current_setting('test.crm_code')))->>'status','referral_invalid','obvious self-attribution denied early');

select set_config('test.crm_lead',pg_temp.crm_send(211,'lead_create',pg_temp.crm_create('Synthetic Enquiry','Lead@Example.test')
  ||jsonb_build_object('code',current_setting('test.crm_code'),'staff',pg_temp.crm_id(3)::text,'note','Requested a trial'))->>'id',true);
select is(pg_temp.crm_read('detail','lead')#>>'{data,lead,email}','lead@example.test','contact is normalized in the private detail');
select is(pg_temp.crm_read('detail','lead')#>>'{data,activity,0,note}','Requested a trial','initial note is appended');
select is(pg_temp.crm_send(211,'lead_create',pg_temp.crm_create('Synthetic Enquiry','Lead@Example.test')
  ||jsonb_build_object('code',current_setting('test.crm_code'),'staff',pg_temp.crm_id(3)::text,'note','Requested a trial'))->>'id',pg_temp.crm_key('lead')::text,'retry returns the original lead');
select is(pg_temp.crm_send(211,'lead_create',pg_temp.crm_create('Different payload'))->>'status','stale','request reuse with a changed payload is rejected');
select ok(not (pg_temp.crm_read()#>'{data,0}' ? 'email'),'pipeline omits contact information');
select is(pg_temp.crm_send(212,'lead_stage','{"stage":"converted"}','lead',1)->>'status','invalid_transition','conversion cannot be faked via stage');
select is(pg_temp.crm_send(213,'lead_stage','{"stage":"contacted"}','lead',1)->>'status','saved','contacted stage recorded');
select is(pg_temp.crm_send(214,'lead_note','{"note":"Stale"}','lead',1)->>'status','stale','stale revision cannot change lead');
select is(pg_temp.crm_send(215,'convert','{"mode":"existing","number":"CRM-REF"}','lead',2)->>'status','self_referral','linked self-referral denied');
select is(pg_temp.crm_send(216,'refer',jsonb_build_object('code',current_setting('test.crm_code')),'lead',2)->>'status','duplicate','second attribution deferred even with identical code');
select set_config('test.crm_task',pg_temp.crm_send(217,'task_create',jsonb_build_object('summary','Review introduction',
  'day',pg_temp.crm_read() ->> 'today','staff',pg_temp.crm_id(2)::text),'lead',2)->>'id',true);
select is(pg_temp.crm_read('followups')#>>'{data,0,lead_id}',pg_temp.crm_key('lead')::text,'follow-up appears in active queue');

reset role;
insert into studio_private.communication_preferences(gym_id,recipient,channel,category,enabled)
  values(pg_temp.crm_id(10),pg_temp.crm_id(2),'in_app','service',false);
set local role authenticated;
select is(pg_temp.crm_send(218,'task_remind',jsonb_build_object('id',pg_temp.crm_key('task')::text),'lead',3)->>'status','reminder_disabled','service opt-out is respected');
reset role;
update studio_private.communication_preferences set enabled=true where (gym_id,recipient,channel,category)=(pg_temp.crm_id(10),pg_temp.crm_id(2),'in_app','service');
set local role authenticated;
select is(pg_temp.crm_send(219,'task_remind',jsonb_build_object('id',pg_temp.crm_key('task')::text),'lead',3)->>'status','saved','due follow-up generates in-app reminder');
select is(pg_temp.crm_send(220,'task_remind',jsonb_build_object('id',pg_temp.crm_key('task')::text),'lead',4)->>'status','already_reminded','new request cannot duplicate the reminder');
select is(pg_temp.crm_send(221,'review','{"decision":"approved","note":"Early review"}','lead',4)->>'status','invalid_transition','points require conversion first');
select set_config('test.crm_trial',pg_temp.crm_send(222,'trial_schedule',jsonb_build_object('start',
  to_char((now() at time zone 'Asia/Karachi')+interval '1 day','YYYY-MM-DD"T"HH24:MI'),'occurrence',''),'lead',4)->>'id',true);
select is(pg_temp.crm_read('detail','lead')#>>'{data,lead,stage}','trial_scheduled','trial schedule sets the correct stage');
select is(pg_temp.crm_send(223,'convert','{"mode":"walk_in","number":"CRM-NEW"}','lead',5)->>'status','invalid_transition','open trial must be closed before conversion');
select is(pg_temp.crm_send(224,'trial_transition',jsonb_build_object('id',pg_temp.crm_key('trial')::text,'state','checked_in'),'lead',5)->>'status','invalid_transition','cannot check in a future day');
reset role;
update studio_private.crm_trials set visit_at=now() where id=pg_temp.crm_key('trial');
set local role authenticated;
select is(pg_temp.crm_send(225,'trial_transition',jsonb_build_object('id',pg_temp.crm_key('trial')::text,'state','checked_in'),'lead',5)->>'status','saved','gym-local check-in saved');
select is(pg_temp.crm_send(226,'trial_transition',jsonb_build_object('id',pg_temp.crm_key('trial')::text,'state','completed'),'lead',6)->>'status','saved','attended trial completes');
select is(pg_temp.crm_read()#>>'{metrics,trial_completed}','1','completed trial is counted once');
select set_config('test.crm_member',pg_temp.crm_send(227,'convert','{"mode":"walk_in","number":"crm-new"}','lead',7)->>'id',true);
select is(pg_temp.crm_send(227,'convert','{"mode":"walk_in","number":"crm-new"}','lead',7)->>'id',pg_temp.crm_key('member')::text,'conversion retries reuse the member');
select is(pg_temp.crm_send(228,'convert','{"mode":"walk_in","number":"CRM-OTHER"}','lead',8)->>'status','already_converted','second conversion cannot make a member');
select is(pg_temp.crm_read()#>>'{metrics,trial_converted}','1','conversion analytics link trial outcome to actual converted record');
select is(pg_temp.crm_read('detail','lead')#>>'{data,referral,state}','pending','converted referral requires approval');
select is(pg_temp.crm_send(229,'review','{"decision":"approved","note":"Synthetic eligibility checked"}','lead',8)->>'status','saved','manual approval earns one recognition point');
select is(pg_temp.crm_send(229,'review','{"decision":"approved","note":"Synthetic eligibility checked"}','lead',8)->>'status','saved','approval replay succeeds without another award');
select is(pg_temp.crm_send(230,'review','{"decision":"rejected","note":"Late change"}','lead',9)->>'status','stale','recognition decision is immutable');
select is(pg_temp.crm_read('detail','lead')#>>'{data,referral,points}','1','one point is shown in referral history');
select set_config('test.crm_duplicate',pg_temp.crm_send(231,'lead_create',pg_temp.crm_create('Similar enquiry','lead@example.test'))->>'id',true);
select is(pg_temp.crm_read('detail','duplicate')#>>'{data,similar_leads,0,id}',pg_temp.crm_key('lead')::text,'possible contact match is flagged without a merge');
select is(pg_temp.crm_send(232,'convert','{"mode":"walk_in","number":"CRM-DUP"}','duplicate',1)->>'status','duplicate','duplicate contact cannot create another member');
select is(pg_temp.crm_send(233,'convert','{"mode":"existing","number":"CRM-EXIST"}','duplicate',1)->>'status','duplicate','duplicate converted contact is held for manual review');
select set_config('test.crm_existing',pg_temp.crm_send(234,'lead_create',pg_temp.crm_create('Synthetic Existing'))->>'id',true);
select is(pg_temp.crm_send(235,'convert','{"mode":"existing","number":"CRM-NEW"}','existing',1)->>'status','duplicate','member can only have one conversion attribution');
select is(pg_temp.crm_send(236,'convert','{"mode":"existing","number":"CRM-EXIST"}','existing',1)->>'id',pg_temp.crm_id(15)::text,'Admin can explicitly link an existing member');

select is(pg_temp.crm_actor(3),pg_temp.crm_id(3),'verify assigned trainer identity');
select throws_ok($$select pg_temp.crm_read()$$,'42501',null,'assigned trainer cannot query CRM contacts');
select throws_ok($$select pg_temp.crm_send(240,'lead_note','{"note":"blocked"}','lead',9)$$,'42501',null,'trainer cannot alter CRM');
select is(pg_temp.crm_actor(4),pg_temp.crm_id(4),'verify member identity');
select throws_ok($$select pg_temp.crm_read('codes')$$,'42501',null,'member cannot read unrelated codes');
select is(pg_temp.crm_actor(7),pg_temp.crm_id(7),'verify revoked Admin identity');
select throws_ok($$select pg_temp.crm_read()$$,'42501',null,'revoked Admin denied');
select is(pg_temp.crm_actor(1,true),pg_temp.crm_id(1),'verify anonymous Auth JWT subject');
select throws_ok($$select pg_temp.crm_read()$$,'42501',null,'anonymous Auth cannot read CRM');
select is(pg_temp.crm_actor(1,false,true),pg_temp.crm_id(1),'verify recovery JWT subject');
select throws_ok($$select pg_temp.crm_send(241,'lead_create',pg_temp.crm_create('Recovery denied'))$$,'42501',null,'recovery sessions cannot write CRM');
reset role;
select is((select count(*) from studio_private.crm_points),1::bigint,'only one recognition ledger entry persisted');
select is((select count(*) from public.members where (id,status,member_number)=(pg_temp.crm_key('member'),'active','CRM-NEW') and user_id is null),1::bigint,'conversion creates only the intended active unlinked walk-in');
select is((select count(*) from public.membership_assignments where gym_id=pg_temp.crm_id(10)),0::bigint,'no paid or unpaid terms implied on conversion');
select is((select count(*) from public.payment_entries where gym_id=pg_temp.crm_id(10)),0::bigint,'no billing entry created');
select is((select count(*) from public.attendance where gym_id=pg_temp.crm_id(10)),0::bigint,'trial check-in stays outside member attendance');
select is((select recipient from studio_private.communication_events where kind='crm_follow_up'),pg_temp.crm_id(2),'assigned Admin gets the reminder');
select is((select count(*) from studio_private.communication_deliveries d join studio_private.communication_events e on e.id=d.event_id where e.kind='crm_follow_up'),0::bigint,'CRM never queues external delivery');
update public.gyms set status='suspended' where id=pg_temp.crm_id(10);
set local role authenticated;
select is(pg_temp.crm_actor(1),pg_temp.crm_id(1),'verify Admin JWT for suspended gym');
select throws_ok($$select pg_temp.crm_read()$$,'42501',null,'gym suspension promptly denies CRM');
reset role;
select * from finish();
rollback;
