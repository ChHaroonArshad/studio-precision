begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();

create function pg_temp.nid(n int) returns uuid language sql immutable as $$
  select ('96500000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.nactor(n int, anonymous boolean default false, recovery boolean default false)
returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.nid(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.nid(n),'role','authenticated',
    'is_anonymous',anonymous,'amr',case when recovery then '["recovery"]'::jsonb else '["password"]'::jsonb end)::text,true);
  return auth.uid();
end $$;
create function pg_temp.nboard(role text,view text,member int default null,gym int default 10) returns jsonb language sql as $$
  select public.nutrition_board(pg_temp.nid(gym),role,view,'',false,0,null,null,pg_temp.nid(member),null)
$$;
create function pg_temp.nwrite(role text,req int,kind text,body jsonb,gym int default 10) returns boolean language sql as $$
  select public.nutrition_write(pg_temp.nid(gym),role,pg_temp.nid(req),kind,body)
$$;
create function pg_temp.nfood(label text, energy text default '110.123') returns jsonb language sql as $$
  select jsonb_build_object('name',label,'category','grains','serving','1','unit','piece',
    'kcal',energy,'protein','3.4','carbs','18.2','fat','2.77','fiber','','source','Synthetic estimate for local QA')
$$;
create function pg_temp.nday() returns date language sql stable as $$
  select (now() at time zone 'Asia/Karachi')::date
$$;
create function pg_temp.nkey(k text) returns uuid language sql stable as $$
  select current_setting('test.nutrition_'||k)::uuid
$$;

insert into auth.users(id,email) select pg_temp.nid(n),'nutrition-'||n||'@example.test' from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.nid(10),'Nutrition Lab One','nutrition-lab-one','active'),
  (pg_temp.nid(20),'Nutrition Lab Two','nutrition-lab-two','active');
insert into public.gym_members(gym_id,user_id,role,status)
  select pg_temp.nid(g),pg_temp.nid(u),r,'active'
  from (values(10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(20,5,'gym_admin'),(20,6,'member'),(10,7,'trainer')) f(g,u,r);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.nid(10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]'),
        (pg_temp.nid(20),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name)
  select pg_temp.nid(id),pg_temp.nid(g),pg_temp.nid(u),'NUT-'||id,'Synthetic Member '||id
  from (values(13,10,3),(14,10,4),(26,20,6)) f(id,g,u);
insert into public.trainer_assignments(id,gym_id,member_id,trainer_id)
  values(pg_temp.nid(30),pg_temp.nid(10),pg_temp.nid(13),pg_temp.nid(2));

select ok(not has_function_privilege('authenticated','studio_private.nutrition_food_snapshot(uuid,uuid)','execute'),
  'ordinary callers cannot execute the internal food lookup');
select ok(not has_table_privilege('authenticated','studio_private.nutrition_diary','select'),'ordinary users cannot query diary storage directly');
select ok(not has_function_privilege('service_role','public.nutrition_write(uuid,text,uuid,text,jsonb)','execute'),'service role has no nutrition writer access');
select ok(not has_column_privilege('studio_nutrition_operator','studio_private.nutrition_versions','items','update'),'published content cannot be rewritten by the restricted role');
select ok(not has_table_privilege('studio_nutrition_operator','studio_private.nutrition_diary_revisions','delete'),'correction history cannot be deleted by the restricted role');
select is((select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='studio_private' and c.relkind='r' and c.relname like 'nutrition_%' and c.relrowsecurity),
  8::bigint,'every nutrition table enforces RLS');

set local role authenticated;
select is(pg_temp.nactor(1),pg_temp.nid(1),'Gym Admin identity is verified');
select ok(pg_temp.nwrite('gym_admin',100,'food',pg_temp.nfood('Whole wheat roti')),'admin adds food with source and serving');
select ok(pg_temp.nwrite('gym_admin',100,'food',pg_temp.nfood('Whole wheat roti')),'identical request replay is idempotent');
select ok(not pg_temp.nwrite('gym_admin',100,'food',pg_temp.nfood('Chana')),'changed payload on same request is rejected');
select throws_ok($$select pg_temp.nwrite('gym_admin',101,'food',pg_temp.nfood('Invalid','-1'))$$,'22023',null,'negative energy is rejected');
select throws_ok($$select pg_temp.nwrite('gym_admin',102,'food',pg_temp.nfood('Invalid')||'{"serving":"0"}')$$,'23514',null,'zero serving is rejected');
select throws_ok($$select pg_temp.nwrite('gym_admin',103,'food',pg_temp.nfood('whole wheat roti'))$$,'23505',null,'normalized duplicate food is rejected');
select is(jsonb_array_length(pg_temp.nboard('gym_admin','foods')->'foods'),1,'only one food exists after retries and validation');
select set_config('test.nutrition_roti',pg_temp.nboard('gym_admin','foods')#>>'{foods,0,id}',true);
select is(pg_temp.nboard('gym_admin','foods')#>>'{foods,0,source}','Synthetic estimate for local QA','provenance is readable');
select throws_ok($$select pg_temp.nboard('gym_admin','diary',13)$$,'42501',null,'admin cannot read an individual diary');
select throws_ok($$select pg_temp.nboard('gym_admin','foods',null,20)$$,'42501',null,'admin cannot read another gym');

select is(pg_temp.nactor(5),pg_temp.nid(5),'second gym admin identity is verified');
select ok(pg_temp.nwrite('gym_admin',104,'food',pg_temp.nfood('Oats'),20),'second gym creates a separate catalogue');
select set_config('test.nutrition_oats',pg_temp.nboard('gym_admin','foods',null,20)#>>'{foods,0,id}',true);

select is(pg_temp.nactor(2),pg_temp.nid(2),'trainer identity is verified');
select ok(pg_temp.nwrite('trainer',105,'food',pg_temp.nfood('Banana')),'trainer creates a gym food');
select throws_ok($$select pg_temp.nwrite('trainer',106,'archive',jsonb_build_object('id',pg_temp.nkey('roti'),'archived',true))$$,
  '42501',null,'trainer cannot archive shared foods');
select throws_ok($$select pg_temp.nwrite('trainer',107,'plan',jsonb_build_object('name','Rejected','days',1,'version',0,
  'items',jsonb_build_array(jsonb_build_object('day',1,'meal','breakfast','food_id',pg_temp.nkey('oats'),'portion','1'))))$$,
  '22023',null,'a draft cannot include a cross-tenant food');
select ok(pg_temp.nwrite('trainer',108,'plan',jsonb_build_object('name','Wellness rotation','days',2,'version',0,
  'items',jsonb_build_array(jsonb_build_object('day',1,'meal','breakfast','food_id',pg_temp.nkey('roti'),'portion','0.333','notes','Local test preparation')))),
  'trainer creates a versioned meal plan');
select set_config('test.nutrition_plan',pg_temp.nboard('trainer','plans')#>>'{plans,0,id}',true);
select throws_ok($$select pg_temp.nwrite('trainer',109,'assign',jsonb_build_object('id',pg_temp.nkey('plan'),'version',1,'member_id',pg_temp.nid(13),'day',pg_temp.nday()))$$,
  '42501',null,'unpublished plan cannot be assigned');
select ok(pg_temp.nwrite('trainer',110,'publish',jsonb_build_object('id',pg_temp.nkey('plan'),'version',1)),'trainer publishes their own draft');
select throws_ok($$select pg_temp.nwrite('trainer',111,'assign',jsonb_build_object('id',pg_temp.nkey('plan'),'version',1,'member_id',pg_temp.nid(14),'day',pg_temp.nday()))$$,
  '42501',null,'trainer cannot assign to an unassigned member');
select ok(pg_temp.nwrite('trainer',112,'assign',jsonb_build_object('id',pg_temp.nkey('plan'),'version',1,'member_id',pg_temp.nid(13),'day',pg_temp.nday())),
  'currently assigned trainer can assign a published version');
select throws_ok($$select pg_temp.nwrite('trainer',113,'assign',jsonb_build_object('id',pg_temp.nkey('plan'),'version',1,'member_id',pg_temp.nid(13),'day',pg_temp.nday()))$$,
  '23505',null,'only one plan may start for the member on a given day');
select ok(pg_temp.nwrite('trainer',114,'guidance',jsonb_build_object('member_id',pg_temp.nid(13),'day',pg_temp.nday(),'note','Remember to carry water for training.')),
  'assigned trainer can share general guidance');
select is(pg_temp.nboard('trainer','diary',14)->>'member',null,'unassigned member diary resolves to no data');
select ok(pg_temp.nwrite('trainer',126,'plan',jsonb_build_object('id',pg_temp.nkey('plan'),'name','Updated rotation','days',1,'version',1,
  'items',jsonb_build_array(jsonb_build_object('day',1,'meal','snack','food_id',pg_temp.nkey('roti'),'portion','2')))),
  'editing an assigned plan creates a new draft version');
select is(public.nutrition_board(pg_temp.nid(10),'trainer','plans','',false,0,pg_temp.nkey('plan'),1,null,null)
  #>>'{plan,selected,items,0,portion}','0.333','the original published version is still reviewable');
select is(public.nutrition_board(pg_temp.nid(10),'trainer','plans','',false,0,pg_temp.nkey('plan'),null,null,null)
  #>>'{plan,selected,items,0,portion}','2','the latest draft has the new portion');
select is(jsonb_array_length(public.nutrition_board(pg_temp.nid(10),'trainer','plans','',false,0,pg_temp.nkey('plan'),null,null,null)
  #>'{plan,versions}'),2,'version history lists both revisions');

select is(pg_temp.nactor(3),pg_temp.nid(3),'member identity is verified');
select is(pg_temp.nboard('member','diary',14)->>'member',pg_temp.nid(13)::text,'forged member selector still resolves to self');
select is(pg_temp.nboard('member','diary')->>'today',pg_temp.nday()::text,'diary date uses configured gym timezone');
select is(pg_temp.nboard('member','diary')#>>'{meal_plan,items,0,food,name}','Whole wheat roti','member sees published serving snapshot');
select is(pg_temp.nboard('member','diary')#>>'{meal_plan,version}','1','existing assignment does not follow a later draft');
select is(pg_temp.nboard('member','diary')#>>'{guidance,0,note}','Remember to carry water for training.','member sees scoped guidance');
select throws_ok($$select pg_temp.nwrite('member',115,'log',jsonb_build_object('id',pg_temp.nkey('oats'),'meal','snack','portion','1','day',pg_temp.nday()))$$,
  '22023',null,'member cannot log a food from another gym');
select throws_ok($$select pg_temp.nwrite('member',116,'log',jsonb_build_object('id',pg_temp.nkey('roti'),'meal','snack','portion','0','day',pg_temp.nday()))$$,
  '22023',null,'zero diary portion is rejected');
select ok(pg_temp.nwrite('member',117,'log',jsonb_build_object('id',pg_temp.nkey('roti'),'meal','lunch','portion','0.333','day',pg_temp.nday(),'member_id',pg_temp.nid(14))),
  'member log with forged ownership remains self scoped');
select is(pg_temp.nboard('member','diary')#>>'{totals,kcal}','36.670959','fractional nutrient total is exact');
select is(pg_temp.nboard('member','diary')#>>'{totals,fiber}',null,'unknown fiber is not reported as zero');
select set_config('test.nutrition_entry',pg_temp.nboard('member','diary')#>>'{items,0,id}',true);
select ok(pg_temp.nwrite('member',118,'correct',jsonb_build_object('id',pg_temp.nkey('entry'),'version',1,'portion','1.234','voided',false)),
  'member writes an append-only correction');
select throws_ok($$select pg_temp.nwrite('member',119,'correct',jsonb_build_object('id',pg_temp.nkey('entry'),'version',1,'portion','1','voided',false))$$,
  '40001',null,'stale correction cannot replace the new revision');
select ok(pg_temp.nwrite('member',120,'log',jsonb_build_object('meal','water','portion','250.5','day',pg_temp.nday())),'water is logged in milliliters');
select is(pg_temp.nboard('member','diary')#>>'{totals,water}','250.5','water does not mix into nutrients');
select is(pg_temp.nboard('member','diary')#>>'{recent,0,id}',pg_temp.nkey('roti')::text,'recent foods are available to log again');
select throws_ok($$select pg_temp.nwrite('member',121,'food',pg_temp.nfood('Unauthorized'))$$,'42501',null,'member cannot create a shared food');

select is(pg_temp.nactor(4),pg_temp.nid(4),'second member identity is verified');
select is(jsonb_array_length(pg_temp.nboard('member','diary',13)->'items'),0,'second member cannot read the first member diary');
select throws_ok($$select pg_temp.nwrite('member',122,'correct',jsonb_build_object('id',pg_temp.nkey('entry'),'version',2,'portion','1','voided',true))$$,
  '42501',null,'second member cannot edit the first member diary');
select is(pg_temp.nactor(7),pg_temp.nid(7),'another trainer identity is verified');
select is(pg_temp.nboard('trainer','diary',13)->>'member',null,'another trainer cannot read the member diary');
select throws_ok($$select pg_temp.nwrite('trainer',123,'publish',jsonb_build_object('id',pg_temp.nkey('plan'),'version',1))$$,'42501',null,'another trainer cannot publish the first trainer plan');

select is(pg_temp.nactor(1),pg_temp.nid(1),'admin returns');
select ok(pg_temp.nwrite('gym_admin',124,'archive',jsonb_build_object('id',pg_temp.nkey('roti'),'archived',true)),'admin archives a food');
select is(jsonb_array_length(public.nutrition_board(pg_temp.nid(10),'gym_admin','foods','roti',true,0,null,null,null,null)->'foods'),
  1,'archived food is searchable by admin');
select is(pg_temp.nactor(3),pg_temp.nid(3),'member returns');
select is(pg_temp.nboard('member','diary')#>>'{items,0,food,nutrients,kcal}','110.123','archiving does not mutate logged estimates');
select is(pg_temp.nboard('member','diary')#>>'{meal_plan,items,0,food,nutrients,kcal}','110.123','archiving does not mutate published plan estimates');
select is(jsonb_array_length(pg_temp.nboard('member','diary')->'recent'),0,'archived foods cannot be quick-added');
select is(pg_temp.nactor(3,true),pg_temp.nid(3),'anonymous JWT still has a subject');
select throws_ok($$select pg_temp.nboard('member','diary')$$,'42501',null,'anonymous Auth cannot negotiate member scope');
select is(pg_temp.nactor(3,false,true),pg_temp.nid(3),'recovery JWT still has a subject');
select throws_ok($$select pg_temp.nboard('member','diary')$$,'42501',null,'recovery JWT cannot negotiate member scope');
reset role;

select is((select count(*) from studio_private.nutrition_diary_revisions r where entry_id=pg_temp.nkey('entry')),2::bigint,'original and corrected entry are both stored');
update public.gym_members set status='revoked' where gym_id=pg_temp.nid(10) and user_id=pg_temp.nid(3);
set local role authenticated;
select is(pg_temp.nactor(3),pg_temp.nid(3),'revoked member retains Auth identity');
select throws_ok($$select pg_temp.nboard('member','diary')$$,'42501',null,'revoked member cannot read their diary');
reset role;
update public.gym_members set status='active' where gym_id=pg_temp.nid(10) and user_id=pg_temp.nid(3);
update public.gym_members set status='revoked' where gym_id=pg_temp.nid(10) and user_id=pg_temp.nid(2);
set local role authenticated;
select is(pg_temp.nactor(2),pg_temp.nid(2),'revoked trainer retains Auth identity');
select throws_ok($$select pg_temp.nboard('trainer','diary',13)$$,'42501',null,'revocation denies the trainer workspace');
reset role;
update public.gym_members set status='active' where gym_id=pg_temp.nid(10) and user_id=pg_temp.nid(2);
set local role authenticated;
select is(pg_temp.nboard('trainer','diary',13)->>'member',null,'restoring a trainer does not revive ended diary scope');
reset role;
update public.gyms set status='suspended' where id=pg_temp.nid(10);
set local role authenticated;
select is(pg_temp.nactor(3),pg_temp.nid(3),'suspended gym member retains Auth identity');
select throws_ok($$select pg_temp.nboard('member','diary')$$,'42501',null,'suspended gym denies existing diary');
select throws_ok($$select pg_temp.nwrite('member',125,'log',jsonb_build_object('meal','water','portion','250','day',pg_temp.nday()))$$,'42501',null,'suspended gym denies logging');
reset role;
set local role anon;
select throws_ok($$select pg_temp.nboard('member','diary')$$,'42501',null,'signed-out API caller cannot execute board');
reset role;

select finish();
rollback;
