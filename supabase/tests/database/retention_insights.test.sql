begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.ri_id(n int) returns uuid language sql immutable as $$
  select ('72100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.ri_actor(n int,anonymous boolean default false,recovery boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.ri_id(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.ri_id(n),'role','authenticated','is_anonymous',anonymous,
    'amr',case when recovery then '["recovery"]'::jsonb else '["password"]'::jsonb end)::text,true);
  return auth.uid();
end $$;
create function pg_temp.ri_today() returns date language sql stable as $$select (now() at time zone 'Asia/Karachi')::date$$;
create function pg_temp.ri_read(view text default 'people',signal text default 'attention',search text default '',gym int default 10,page_offset int default 0)
returns jsonb language sql volatile as $$select public.retention_board(pg_temp.ri_id(gym),view,signal,search,page_offset)$$;
create function pg_temp.ri_saved(k text) returns jsonb language sql stable as $$select current_setting('test.retention_'||k)::jsonb$$;

insert into auth.users(id,email,email_confirmed_at) select pg_temp.ri_id(n),'retention-'||n||'@example.test',now() from generate_series(1,8) n;
insert into public.profiles(id,full_name) values(pg_temp.ri_id(2),'Local Trainer'),(pg_temp.ri_id(6),'Foreign Trainer');
insert into public.gyms(id,name,slug,status) values
  (pg_temp.ri_id(10),'Retention Test One','retention-test-one','active'),(pg_temp.ri_id(20),'Retention Test Two','retention-test-two','active'),
  (pg_temp.ri_id(30),'Retention Without Timezone','retention-test-three','active');
insert into public.gym_members(gym_id,user_id,role,status) select pg_temp.ri_id(g),pg_temp.ri_id(u),r,s from (values
  (10,1,'gym_admin','active'),(10,2,'trainer','active'),(10,3,'member','active'),(10,4,'gym_admin','revoked'),
  (20,5,'gym_admin','active'),(20,6,'trainer','active'),(20,7,'member','active'),(30,8,'gym_admin','active')) t(g,u,r,s);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
  (pg_temp.ri_id(10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]'),(pg_temp.ri_id(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name,status) values
  (pg_temp.ri_id(13),pg_temp.ri_id(10),pg_temp.ri_id(3),'RET-01','First Member','active'),
  (pg_temp.ri_id(14),pg_temp.ri_id(10),null,'RET-02','Quiet Member','active'),
  (pg_temp.ri_id(15),pg_temp.ri_id(10),null,'RET-03','Archived Test','archived'),
  (pg_temp.ri_id(16),pg_temp.ri_id(10),null,'RET-04','Renewed Member','active'),
  (pg_temp.ri_id(27),pg_temp.ri_id(20),pg_temp.ri_id(7),'FOREIGN-01','Foreign Member','active');
insert into public.attendance(gym_id,member_id,timezone,checked_in_at)
select pg_temp.ri_id(g),pg_temp.ri_id(m),'Asia/Karachi',((pg_temp.ri_today()+d+time '00:20') at time zone 'Asia/Karachi')
from (values (10,13,-56),(10,13,-48),(10,13,-35),(10,13,-29),(10,13,-28),(10,13,-1),(10,13,0),
  (10,13,-57),(10,14,-40),(20,27,-3),(20,27,-4)) f(g,m,d);
insert into public.membership_plans(gym_id,id,name,duration_months,price_minor,currency,currency_minor_digits)
values(pg_temp.ri_id(10),pg_temp.ri_id(40),'Test Monthly',1,100,'PKR',2);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select pg_temp.ri_id(t),pg_temp.ri_id(10),pg_temp.ri_id(m),pg_temp.ri_id(40),pg_temp.ri_today()-20,'Test Monthly',1,100,'PKR',2
from (values(41,13),(42,16)) f(t,m);
insert into public.membership_assignments(gym_id,member_id,plan_id,previous_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
select gym_id,member_id,plan_id,id,ends_before,plan_name,duration_months,price_minor,currency,currency_minor_digits
from public.membership_assignments where id=pg_temp.ri_id(42);
insert into public.workout_templates(gym_id,id,author_id,name,notes) values(pg_temp.ri_id(10),pg_temp.ri_id(50),pg_temp.ri_id(2),'Test programme','');
insert into public.workout_assignments(id,gym_id,member_id,template_id,template_revision,request_id,scheduled_on,timezone,title,notes,
  prescription,assigned_at,completed_at,ended_at)
select pg_temp.ri_id(i),pg_temp.ri_id(10),pg_temp.ri_id(13),pg_temp.ri_id(50),1,gen_random_uuid(),pg_temp.ri_today()+d,'Asia/Karachi',
  'Test workout','Protected template text','[{"synthetic":true}]',now()-interval '60 days',
  case when i=53 then now()-interval '2 days' end,case when i=55 then now()-interval '2 days' end
from (values(51,-28),(52,-3),(53,-2),(54,0),(55,-4)) f(i,d);
insert into public.trainer_assignments(gym_id,member_id,trainer_id) values
  (pg_temp.ri_id(10),pg_temp.ri_id(13),pg_temp.ri_id(2)),(pg_temp.ri_id(20),pg_temp.ri_id(27),pg_temp.ri_id(6));
insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id) values
  (pg_temp.ri_id(60),pg_temp.ri_id(10),'Local class','',30,1,pg_temp.ri_id(2)),
  (pg_temp.ri_id(61),pg_temp.ri_id(20),'Foreign class','',30,1,pg_temp.ri_id(6));
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
select pg_temp.ri_id(id),pg_temp.ri_id(gym),pg_temp.ri_id(kind),pg_temp.ri_id(trainer),'Coach','Sample session','','UTC',
  now()+d*interval '1 day',now()+d*interval '1 day'+interval '30 minutes',1
from (values(62,10,60,2,-39),(63,10,60,2,-37),(64,10,60,2,-3),(65,10,60,2,-2),(66,10,60,2,1),
  (67,10,60,2,2),(68,20,61,6,-2),(69,20,61,6,1)) f(id,gym,kind,trainer,d);
insert into public.class_bookings(gym_id,session_id,member_id,request_id,booked_at) select
  pg_temp.ri_id(g),pg_temp.ri_id(s),pg_temp.ri_id(m),gen_random_uuid(),now()-interval '45 days'
  from (values(10,62,13),(10,63,13),(10,64,14),(20,68,27)) f(g,s,m);
update public.class_sessions set cancelled_at=now() where id=pg_temp.ri_id(67);
insert into studio_private.crm_leads(id,gym_id,name,email,source,created_at,stage,converted_member) values
  (pg_temp.ri_id(71),pg_temp.ri_id(10),'Local private CRM contact','hidden@example.test','walk_in',now()-interval '5 days','converted',pg_temp.ri_id(14)),
  (pg_temp.ri_id(72),pg_temp.ri_id(10),'Local older contact',null,'other',now()-interval '10 days','contacted',null),
  (pg_temp.ri_id(73),pg_temp.ri_id(20),'Foreign private contact','foreign@example.test','website',now()-interval '4 days','new',null);
insert into studio_private.crm_activity(gym_id,lead_id,actor,request_id,kind,request_hash,result,occurred_at)
values(pg_temp.ri_id(10),pg_temp.ri_id(71),pg_temp.ri_id(1),gen_random_uuid(),'convert',sha256('fixture'::bytea),pg_temp.ri_id(14),now()-interval '3 days');

select ok(not has_function_privilege('anon','public.retention_board(uuid,text,text,text,integer)','execute'),'signed-out RPC denied');
select ok(not has_function_privilege('service_role','public.retention_board(uuid,text,text,text,integer)','execute'),'service role gains no reporting access');
select ok(not has_function_privilege('authenticated','studio_private.retention_people(uuid,date,text,text,text,integer)','execute'),'caller cannot choose its evidence date directly');
select ok(not has_function_privilege('authenticated','studio_private.retention_operations(uuid,date,text,text,integer)','execute'),'private report helper inaccessible');
select ok(not (select rolcanlogin or rolbypassrls from pg_roles where rolname='studio_retention_reader'),'report owner cannot log in or bypass RLS');
select ok(not has_column_privilege('studio_retention_reader','studio_private.crm_leads','email','select'),'retention has no CRM contact grant');
select ok(not has_column_privilege('studio_retention_reader','studio_private.crm_activity','note','select'),'retention has no note grant');
select ok(not has_column_privilege('studio_retention_reader','public.workout_assignments','prescription','select'),'retention reads no workout prescription');
select ok(not has_column_privilege('studio_retention_reader','public.members','full_name','update'),'retention cannot update customer identity');

set local role authenticated;
select is(pg_temp.ri_actor(1),pg_temp.ri_id(1),'verify first gym Admin JWT');
select set_config('test.retention_people',pg_temp.ri_read()::text,true);
select is(pg_temp.ri_saved('people')->>'today',pg_temp.ri_today()::text,'uses gym-local reporting date');
select is(jsonb_array_length(pg_temp.ri_saved('people')->'rows'),1,'only observed actionable evidence matches');
select is(pg_temp.ri_saved('people')#>>'{rows,0,member_number}','RET-01','action links to real permitted member');
select is(pg_temp.ri_saved('people')#>>'{rows,0,recent_visits}','2','recent includes oldest boundary and excludes today');
select is(pg_temp.ri_saved('people')#>>'{rows,0,previous_visits}','4','previous includes 56-day boundary and excludes its predecessor');
select is(pg_temp.ri_saved('people')#>>'{rows,0,scheduled_workouts}','3','counts recent prescribed workouts, excluding current-day and ended records');
select is(pg_temp.ri_saved('people')#>>'{rows,0,completed_workouts}','1','uses actual completion field');
select is(pg_temp.ri_saved('people')#>>'{rows,0,unfinished_workouts}','2','only two past-due assignments remain');
select is(pg_temp.ri_saved('people')#>>'{rows,0,previous_bookings}','2','class bookings reflect the session window');
select is(pg_temp.ri_saved('people')#>>'{rows,0,recent_bookings}','0','no recent reservations for this member');
select is(pg_temp.ri_saved('people')#>'{rows,0,signals}','["renewal","attendance","workouts","classes"]'::jsonb,'four separate evidence rules without a score');
select is(jsonb_array_length(pg_temp.ri_read('people','all')->'rows'),3,'archived and foreign members omitted');
select is(pg_temp.ri_read('people','all','RET-04')#>>'{rows,0,has_renewal}','true','adjacent renewal suppresses expiry follow-up');
select is(pg_temp.ri_read('people','all','Quiet')#>'{rows,0,signals}','[]'::jsonb,'limited history does not produce a decline signal');
select is(jsonb_array_length(pg_temp.ri_read('people','all','%')->'rows'),0,'search treats wildcard characters literally');
select is(jsonb_array_length(pg_temp.ri_read('people','all','',10,12000)->'rows'),0,'bounded pagination returns empty safely');
select throws_ok($$select pg_temp.ri_read('people','all','',10,12001)$$,'22023',null,'direct callers cannot overrun pagination cap');
select set_config('test.retention_classes',pg_temp.ri_read('classes')::text,true);
select is(pg_temp.ri_saved('classes')#>>'{rows,0,sessions}','2','only ended non-cancelled classes in recent period');
select is(pg_temp.ri_saved('classes')#>>'{rows,0,seats}','2','capacity snapshot is the denominator');
select is(pg_temp.ri_saved('classes')#>>'{rows,0,bookings}','1','count of retained past reservations');
select is(pg_temp.ri_saved('classes')#>>'{rows,0,full_sessions}','1','full class count is grounded in booking capacity');
select set_config('test.retention_trainers',pg_temp.ri_read('trainers')::text,true);
select is(pg_temp.ri_saved('trainers')#>>'{rows,0,name}','Local Trainer','trainer identity scoped to own gym');
select is(pg_temp.ri_saved('trainers')#>>'{rows,0,assigned}','1','current active assignments only');
select is(pg_temp.ri_saved('trainers')#>>'{rows,0,upcoming}','1','future cancelled class excluded from workload');
select set_config('test.retention_leads',pg_temp.ri_read('leads')::text,true);
select is(jsonb_array_length(pg_temp.ri_saved('leads')->'rows'),4,'four complete seven-day buckets');
select is(pg_temp.ri_saved('leads')#>>'{rows,3,leads}','1','latest cohort count scoped to gym');
select is(pg_temp.ri_saved('leads')#>>'{rows,3,converted}','1','conversion dated by its audited outcome');
select ok(strpos(pg_temp.ri_saved('leads')::text,'example.test')=0,'no CRM contact details exposed');
select throws_ok($$select pg_temp.ri_read('classes','all','',20)$$,'42501',null,'direct Gym B data access denied');
select is(pg_temp.ri_actor(5),pg_temp.ri_id(5),'verify independent Gym B Admin JWT');
select is(pg_temp.ri_read('people','all','',20)#>>'{rows,0,full_name}','Foreign Member','Gym B Admin sees only their own populated gym');
select is(pg_temp.ri_read('classes','all','',20)#>>'{rows,0,title}','Foreign class','Gym B demand independently scoped');
select is(pg_temp.ri_actor(2),pg_temp.ri_id(2),'verify trainer JWT');
select throws_ok($$select pg_temp.ri_read()$$,'42501',null,'trainer denied even for a currently assigned member');
select is(pg_temp.ri_actor(3),pg_temp.ri_id(3),'verify member JWT');
select throws_ok($$select pg_temp.ri_read()$$,'42501',null,'member denied');
select is(pg_temp.ri_actor(4),pg_temp.ri_id(4),'verify revoked Admin JWT');
select throws_ok($$select pg_temp.ri_read()$$,'42501',null,'revoked Admin denied');
select is(pg_temp.ri_actor(1,true),pg_temp.ri_id(1),'verify anonymous Auth subject');
select throws_ok($$select pg_temp.ri_read()$$,'42501',null,'anonymous Auth denied');
select is(pg_temp.ri_actor(1,false,true),pg_temp.ri_id(1),'verify recovery subject');
select throws_ok($$select pg_temp.ri_read()$$,'42501',null,'recovery denied');
select is(pg_temp.ri_actor(8),pg_temp.ri_id(8),'verify Admin in unconfigured gym');
select is(pg_temp.ri_read('people','all','',30)->>'kind','settings_required','reports require a configured gym timezone');
reset role;
update studio_private.operation_budgets set used=30,minute=date_trunc('minute',clock_timestamp())+interval '3 minutes'
  where actor=pg_temp.ri_id(1) and operation='report';
set local role authenticated;
select is(pg_temp.ri_actor(1),pg_temp.ri_id(1),'verify Admin returning after quota');
select is(pg_temp.ri_read()->>'kind','limited','authorized reports share durable budgeting');
reset role;
update public.gyms set status='suspended' where id=pg_temp.ri_id(10);
set local role authenticated;
select throws_ok($$select pg_temp.ri_read()$$,'42501',null,'suspension denied before quota lookup');
reset role;
select * from finish();
rollback;
