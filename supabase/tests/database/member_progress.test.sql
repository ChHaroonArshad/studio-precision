begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();
create function pg_temp.pid(n int) returns uuid language sql immutable as $$
  select ('82400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.person(n int, recovery boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.pid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.pid(n),'role','authenticated',
    'amr',case when recovery then '["recovery"]'::jsonb else '["password"]'::jsonb end)::text,true);
  return auth.uid();
end $$;
create function pg_temp.pboard(role text,member int default null,gym int default 10) returns jsonb language sql as $$
  select public.member_progress_board(pg_temp.pid(gym),role,pg_temp.pid(member),0)
$$;
create function pg_temp.pwrite(req int,kind text,body jsonb,gym int default 10) returns boolean language sql as $$
  select public.member_progress_write(pg_temp.pid(gym),pg_temp.pid(req),kind,body)
$$;
create function pg_temp.consent(v int,training boolean,measurements boolean,assig int default 30) returns jsonb language sql as $$
  select jsonb_build_object('id',pg_temp.pid(assig),'version',v,'training',training,'measurements',measurements)
$$;
insert into auth.users(id,email) select pg_temp.pid(n),'progress-'||n||'@example.test' from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.pid(10),'Progress Lab One','progress-lab-one','active'),
  (pg_temp.pid(20),'Progress Lab Two','progress-lab-two','active');
insert into public.gym_members(gym_id,user_id,role,status)
  select pg_temp.pid(g),pg_temp.pid(u),r,'active'
  from (values(10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(20,5,'member'),(10,6,'trainer'),(10,7,'member')) f(g,u,r);
insert into public.members(id,gym_id,user_id,member_number,full_name)
  select pg_temp.pid(id),pg_temp.pid(g),pg_temp.pid(u),'PRO-'||id,'Synthetic Progress Member '||id
  from (values(13,10,3),(14,10,4),(25,20,5)) f(id,g,u);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.pid(10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]');
insert into public.trainer_assignments(id,gym_id,member_id,trainer_id)
  values(pg_temp.pid(30),pg_temp.pid(10),pg_temp.pid(13),pg_temp.pid(2));
insert into public.attendance(gym_id,member_id,timezone,checked_in_at) values
  (pg_temp.pid(10),pg_temp.pid(13),'Asia/Karachi',now()),(pg_temp.pid(10),pg_temp.pid(14),'Asia/Karachi',now()),
  (pg_temp.pid(20),pg_temp.pid(25),'UTC',now());
insert into public.workout_templates(gym_id,id,author_id,name,notes)
  values(pg_temp.pid(10),pg_temp.pid(40),pg_temp.pid(2),'Synthetic training','');
insert into public.workout_assignments(gym_id,id,member_id,template_id,template_revision,request_id,scheduled_on,timezone,
  title,notes,prescription,assigned_at,completed_at)
  select pg_temp.pid(10),pg_temp.pid(w),pg_temp.pid(m),pg_temp.pid(40),1,pg_temp.pid(w+10),
    (now() at time zone 'Asia/Karachi')::date,'Asia/Karachi','Synthetic workout','',
    '[{"name":"Dumbbell press"}]',now()-interval '1 hour',now()
  from (values(41,13),(42,14)) f(w,m);
insert into public.workout_set_logs(gym_id,workout_id,position,set_number,performed,weight_kg) values
  (pg_temp.pid(10),pg_temp.pid(41),1,1,5,10.25),(pg_temp.pid(10),pg_temp.pid(41),1,2,5,12.25),
  (pg_temp.pid(10),pg_temp.pid(42),1,1,5,37.50);

select ok(not has_table_privilege('authenticated','studio_private.progress_revisions','select'),'sensitive revisions are private');
select ok(not has_table_privilege('studio_progress_operator','studio_private.progress_revisions','update'),'revision writes are append-only');
set local role authenticated;
select is(pg_temp.person(3),pg_temp.pid(3),'member authenticated identity matches');
select is(pg_temp.pboard('member',14)->>'member',pg_temp.pid(13)::text,'member selector does not change verified identity');
select is(pg_temp.pboard('member')#>>'{sharing,measurements}','false','body measurements are private by default');
select is(jsonb_array_length(pg_temp.pboard('member')->'training'),28,'read model exposes a fixed 28-day window');
select is(pg_temp.pboard('member')#>>'{training,27,attendance}','1','visit chart counts only the verified member day in local time');
select is(pg_temp.pboard('member')#>>'{training,27,workouts}','1','workout chart ignores another member completed session');
select is(pg_temp.pboard('member')#>>'{strength,0,exercise}','Dumbbell press','strength series uses the historical exercise name');
select is(pg_temp.pboard('member')#>>'{strength,0,kg}','12.25','strength series uses the verified member highest logged set');
select throws_ok($$select pg_temp.pwrite(100,'measurement','{"version":0,"notes":"Empty measurement"}')$$,'22023',null,'empty readings are rejected');
select throws_ok($$select pg_temp.pwrite(101,'measurement','{"version":0,"body_fat":"20"}')$$,'22023',null,'body fat requires a measured source');
select throws_ok($$select pg_temp.pwrite(102,'measurement','{"version":0,"height":"-1"}')$$,'22023',null,'negative measurement is rejected');
select ok(pg_temp.pwrite(103,'measurement','{"version":0,"weight":"100","weight_unit":"lb","height":"70","length_unit":"in","notes":"Private notes"}'),
  'member records optional measurements');
select ok(pg_temp.pwrite(103,'measurement','{"version":0,"weight":"100","weight_unit":"lb","height":"70","length_unit":"in","notes":"Private notes"}'),
  'duplicate submit is idempotent');
select is(jsonb_array_length(pg_temp.pboard('member')->'records'),1,'duplicate submit creates no additional reading');
select is(pg_temp.pboard('member')#>>'{records,0,value,weight}','45.359','pound conversion uses exact decimals');
select is(pg_temp.pboard('member')#>>'{records,0,value,height}','177.800','inch conversion uses exact decimals');
select set_config('test.progress_id',pg_temp.pboard('member')#>>'{records,0,id}',true);
select ok(pg_temp.pwrite(111,'measurement',jsonb_build_object('id',current_setting('test.progress_id'),'version',1,
  'weight','46.250','notes','Corrected private note')),'correction appends a new exact version');
select throws_ok($$select pg_temp.pwrite(112,'measurement',jsonb_build_object('id',current_setting('test.progress_id'),'version',1,'weight','47'))$$,
  '40001',null,'stale measurement update cannot replace the new revision');
select throws_ok($$select pg_temp.pwrite(113,'measurement',jsonb_build_object('version',0,'weight','70','day',current_date+3))$$,
  '22023',null,'future dates cannot fabricate measurements');
select ok(pg_temp.pwrite(104,'goal','{"version":0,"title":"Attend consistently","category":"attendance","unit":"visits","status":"active","target":"5","current":"1"}'),
  'member sets their own goal');
select throws_ok($$select pg_temp.pboard('member',null,20)$$,'42501',null,'member cannot jump into another gym');
select is(pg_temp.person(2),pg_temp.pid(2),'assigned trainer identity matches');
select is(jsonb_array_length(pg_temp.pboard('trainer',13)->'records'),0,'assigned trainer sees no measurement without permission');
select is(pg_temp.pboard('trainer',13)->>'training',null,'assigned trainer sees no training analytics without permission');
select throws_ok($$select pg_temp.pwrite(105,'share',pg_temp.consent(0,true,true))$$,'42501',null,'trainer cannot grant access');
select is(pg_temp.person(3),pg_temp.pid(3),'member returns');
select ok(pg_temp.pwrite(106,'share',pg_temp.consent(0,true,true)),'member explicitly shares with their current assigned trainer');
select throws_ok($$select pg_temp.pwrite(107,'share',pg_temp.consent(0,false,false))$$,'40001',null,'stale sharing change cannot overwrite current permission');
select is(pg_temp.person(2),pg_temp.pid(2),'trainer returns');
select is(jsonb_array_length(pg_temp.pboard('trainer',13)->'records'),1,'consent permits the linked measurements only');
select is(pg_temp.pboard('trainer',13)#>>'{records,0,value,notes}',null,'personal notes stay private after sharing');
select is(jsonb_array_length(pg_temp.pboard('trainer',13)->'training'),28,'training sharing enables real aggregate series');
select is(pg_temp.pboard('trainer',13)->>'nutrition_days',null,'nutrition data stays private');
select is(pg_temp.person(4),pg_temp.pid(4),'other member identity matches');
select is(jsonb_array_length(pg_temp.pboard('member',13)->'records'),0,'other member cannot read measurements');
select throws_ok($$select pg_temp.pwrite(108,'hide',jsonb_build_object('id',current_setting('test.progress_id'),'version',1))$$,
  '42501',null,'other member cannot remove a measurement');
select is(pg_temp.person(3),pg_temp.pid(3),'original member returns');
select ok(pg_temp.pwrite(109,'share',pg_temp.consent(1,true,false)),'member withdraws measurement sharing while retaining training sharing');
select is(pg_temp.person(2),pg_temp.pid(2),'trainer returns after consent change');
select is(jsonb_array_length(pg_temp.pboard('trainer',13)->'records'),0,'privacy withdrawal is immediately effective');
reset role;
update public.trainer_assignments set ended_at=clock_timestamp() where id=pg_temp.pid(30);
insert into public.trainer_assignments(id,gym_id,member_id,trainer_id)
  values(pg_temp.pid(31),pg_temp.pid(10),pg_temp.pid(13),pg_temp.pid(6));
set local role authenticated;
select is(pg_temp.pboard('trainer',13)->>'member',null,'reassignment immediately removes former trainer access');
select is(pg_temp.person(6),pg_temp.pid(6),'new trainer identity matches');
select is(pg_temp.pboard('trainer',13)->>'training',null,'new trainer does not inherit historical consent');
select is(pg_temp.person(3),pg_temp.pid(3),'original member can consent for the new assignment');
select ok(pg_temp.pwrite(110,'share',pg_temp.consent(0,true,true,31)),'new assignment requires a separate explicit consent');
reset role;
update public.members set user_id=pg_temp.pid(7) where (gym_id,id)=(pg_temp.pid(10),pg_temp.pid(13));
set local role authenticated;
select is(pg_temp.person(7),pg_temp.pid(7),'replacement Auth link resolves to the replacement member identity');
select is(jsonb_array_length(pg_temp.pboard('member')->'records'),0,'replacement account cannot inherit former account measurements or goals');
select is(pg_temp.person(6),pg_temp.pid(6),'trainer remains assigned to gym member');
select is(pg_temp.pboard('trainer',13)#>>'{sharing,measurements}','false','replacement account does not inherit former sharing');
select is(pg_temp.person(3,true),pg_temp.pid(3),'recovery retains identity');
select throws_ok($$select pg_temp.pboard('member')$$,'42501',null,'recovery session cannot view sensitive progress');
reset role;
select is((select value->>'weight' from studio_private.progress_revisions where entry_id=current_setting('test.progress_id')::uuid and version=1),
  '45.359','correcting a measurement does not overwrite its audit history');
update public.gyms set status='suspended' where id=pg_temp.pid(10);
set local role authenticated;
select is(pg_temp.person(7),pg_temp.pid(7),'suspended gym Member still has a verified identity');
select throws_ok($$select pg_temp.pboard('member')$$,'42501',null,'suspended gym does not permit personal progress reads');
select throws_ok($$select pg_temp.pwrite(114,'measurement','{"version":0,"weight":"70"}')$$,
  '42501',null,'suspended gym does not permit progress writes');
reset role;
set local role anon;
select throws_ok($$select pg_temp.pboard('member')$$,'42501',null,'unauthenticated API caller cannot read progress');
reset role;
select finish();
rollback;
