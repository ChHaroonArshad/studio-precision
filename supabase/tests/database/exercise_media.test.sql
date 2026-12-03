begin;
set local search_path=extensions,public,pg_catalog;
select no_plan();
grant studio_exercise_media_verifier to current_user with inherit false,set true;
create function pg_temp.em_id(n int) returns uuid language sql immutable as $$
  select ('96100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.em_actor(n int, anonymous boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.em_id(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.em_id(n),'role','authenticated',
    'is_anonymous',anonymous,'amr','["password"]'::jsonb)::text,true);
  return auth.uid();
end $$;
create function pg_temp.em_key(key text) returns uuid language sql stable as $$
  select current_setting('test.exercise_media_'||key)::uuid
$$;
create function pg_temp.em_input(marker text default 'a') returns jsonb language sql immutable as $$
  select jsonb_build_object('kind','photo','mime','image/png','bytes',128,'sha256',repeat(marker,64),
    'width',32,'height',32,'seconds',null,'description','Synthetic demonstration','provenance','Local synthetic fixture')
$$;
create function pg_temp.em_reserve(role text,req int,gym int,exercise int,body jsonb default pg_temp.em_input())
returns jsonb language sql as $$
  select public.exercise_media_reserve(pg_temp.em_id(gym),role,pg_temp.em_id(exercise),pg_temp.em_id(req),body)
$$;

insert into auth.users(id,email) select pg_temp.em_id(n),'exercise-media-qa-'||n||'@example.test' from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.em_id(10),'Exercise Media A','exercise-media-a','active'),
  (pg_temp.em_id(20),'Exercise Media B','exercise-media-b','active');
insert into public.gym_members(gym_id,user_id,role,status)
select pg_temp.em_id(g),pg_temp.em_id(u),r,'active' from (values
  (10,1,'gym_admin'),(10,2,'trainer'),(10,3,'member'),(10,4,'member'),(20,5,'gym_admin'),(10,6,'trainer'),(20,7,'member')
) f(g,u,r);
insert into public.members(gym_id,id,user_id,member_number,full_name)
select pg_temp.em_id(g),pg_temp.em_id(m),pg_temp.em_id(u),'MED-'||m,'Synthetic Exercise Member'
from (values(10,13,3),(10,14,4),(20,27,7)) f(g,m,u);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.em_id(10),'Asia/Karachi','PKR','[null,null,null,null,null,null,null]');
insert into public.trainer_assignments(gym_id,member_id,trainer_id) values(pg_temp.em_id(10),pg_temp.em_id(13),pg_temp.em_id(2));
insert into public.exercises(id,gym_id,name,instructions,muscle_group,equipment,kind,image_ref,video_id) values
  (pg_temp.em_id(30),pg_temp.em_id(10),'Synthetic lift','Hold the position','Core','None','reps','studio-floor','AbCdEf123_-'),
  (pg_temp.em_id(31),pg_temp.em_id(20),'Foreign movement','Maintain steady control','Core','None','reps',null,null);

select ok(not has_table_privilege('authenticated','studio_private.exercise_media','select'),'manifest is private');
select ok(not has_table_privilege('studio_exercise_media_verifier','studio_private.exercise_media','update'),'verifier has only function execution');
select ok(not has_function_privilege('authenticated','studio_private.exercise_media_verify(uuid,uuid,uuid,text,int)','execute'),
  'ordinary callers cannot attest that bytes were verified');
select ok(not has_function_privilege('anon','public.exercise_media_asset(uuid,text,uuid,uuid)','execute'),'signed-out caller cannot resolve a media asset');
select ok(not has_table_privilege('service_role','studio_private.exercise_media','insert'),'service API scope did not expand');

set local role authenticated;
select is(pg_temp.em_actor(2),pg_temp.em_id(2),'trainer Auth subject is verified');
select set_config('test.exercise_media_current',pg_temp.em_reserve('trainer',100,10,30)->>'id',true);
select set_config('test.exercise_media_path',pg_temp.em_reserve('trainer',100,10,30)->>'path',true);
select is(pg_temp.em_reserve('trainer',100,10,30)->>'id',pg_temp.em_key('current')::text,'exact retry returns the same reservation');
select throws_ok($$select pg_temp.em_reserve('trainer',100,10,30,pg_temp.em_input('b'))$$,'40001',null,'idempotency rejects a different digest');
select throws_ok($$select pg_temp.em_reserve('trainer',101,10,30)$$,'23505',null,'same verified-byte candidate cannot reserve twice');
select throws_ok($$select pg_temp.em_reserve('trainer',102,10,31)$$,'42501',null,'exercise links cannot cross gyms');
select throws_ok($$select pg_temp.em_reserve('trainer',103,20,31)$$,'42501',null,'trainer cannot switch gym context');
select throws_ok($$select pg_temp.em_reserve('trainer',104,10,30,pg_temp.em_input('b')||'{"mime":"text/html"}')$$,
  '23514',null,'unsupported media types cannot be reserved directly');
select throws_ok($$select pg_temp.em_reserve('trainer',105,10,30,pg_temp.em_input('b')||'{"bytes":5000000}')$$,
  '23514',null,'reservation cannot exceed the upload limit');
select ok(studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),true),'uploader can use only the reserved path');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path')||'.php',true),'path suffix tampering is rejected');
select ok(not studio_private.exercise_media_storage_guard(replace(current_setting('test.exercise_media_path'),'/','/../'),false),'path traversal is rejected');
select is(public.exercise_media_asset(pg_temp.em_id(10),'trainer',pg_temp.em_key('current'),null),null,
  'unverified uploads have no playback asset');
select is(pg_temp.em_actor(3),pg_temp.em_id(3),'member Auth subject is verified');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),false),'member cannot read an unverified file');
select throws_ok($$select pg_temp.em_reserve('member',106,10,30)$$,'42501',null,'member cannot reserve a file');
reset role;

set local role studio_exercise_media_verifier;
do $$
begin
  begin
    perform studio_private.exercise_media_verify(pg_temp.em_id(10),pg_temp.em_key('current'),pg_temp.em_id(2),repeat('f',64),128);
    perform set_config('test.exercise_media_mismatch','accepted',true);
  exception when insufficient_privilege then
    perform set_config('test.exercise_media_mismatch','denied',true);
  end;
  perform set_config('test.exercise_media_verified',
    studio_private.exercise_media_verify(pg_temp.em_id(10),pg_temp.em_key('current'),pg_temp.em_id(2),repeat('a',64),128)::text,true);
end $$;
reset role;
select is(current_setting('test.exercise_media_mismatch'),'denied','verifier refuses a content hash mismatch');
select is(current_setting('test.exercise_media_verified'),'true','restricted verifier can acknowledge the reserved digest');
set local role authenticated;
select is(pg_temp.em_actor(2),pg_temp.em_id(2),'trainer returns');
select is(public.exercise_media_asset(pg_temp.em_id(10),'trainer',pg_temp.em_key('current'),null)->>'id',
  pg_temp.em_key('current')::text,'verified staff playback is scoped');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),true),'verified bytes cannot be overwritten');
select is(public.save_workout_template(pg_temp.em_id(10),null,null,'Synthetic media workout','',jsonb_build_array(jsonb_build_object(
  'exercise_id',pg_temp.em_id(30),'sets',1,'target',5,'rest_seconds',30,'notes',''))),'saved','trainer creates an actual template');
select set_config('test.exercise_media_template',(select id::text from public.workout_templates where name='Synthetic media workout'),true);
select is(public.schedule_workout(pg_temp.em_id(10),pg_temp.em_id(13),pg_temp.em_key('template'),1,
  (now() at time zone 'Asia/Karachi')::date,null,pg_temp.em_id(200)), 'scheduled','workout captures verified media when assigned');
select set_config('test.exercise_media_workout',(select id::text from public.workout_assignments where title='Synthetic media workout'),true);
select is((select prescription#>>'{0,media,0,id}' from public.workout_assignments where id=pg_temp.em_key('workout')),
  pg_temp.em_key('current')::text,'captured ID is stored in the workout snapshot');
select is((select prescription#>>'{0,video_id}' from public.workout_assignments where id=pg_temp.em_key('workout')),
  'AbCdEf123_-','existing YouTube demonstration is preserved');
select ok(public.exercise_media_set_archive(pg_temp.em_id(10),'trainer',pg_temp.em_key('current'),true),'author can archive this asset');
select set_config('test.exercise_media_expiring',pg_temp.em_reserve('trainer',109,10,30,pg_temp.em_input('c')||'{"kind":"thumbnail"}')->>'id',true);
select set_config('test.exercise_media_expired_path',pg_temp.em_reserve('trainer',109,10,30,pg_temp.em_input('c')||'{"kind":"thumbnail"}')->>'path',true);
select is(pg_temp.em_actor(3),pg_temp.em_id(3),'member returns');
select is(public.exercise_media_asset(pg_temp.em_id(10),'member',pg_temp.em_key('current'),pg_temp.em_key('workout'))->>'id',
  pg_temp.em_key('current')::text,'previously assigned member retains the archived workout asset');
select is(public.exercise_media_asset(pg_temp.em_id(10),'member',pg_temp.em_key('current'),null),null,
  'member playback route requires the exact workout context');
select ok(studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),false),
  'storage authorization follows an immutable workout link');
select is(pg_temp.em_actor(4),pg_temp.em_id(4),'another member identity is verified');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),false),
  'other member cannot read the workout media');
select is(pg_temp.em_actor(5),pg_temp.em_id(5),'other gym admin identity is verified');
select is(public.exercise_media_asset(pg_temp.em_id(20),'gym_admin',pg_temp.em_key('current'),null),null,'foreign admin cannot resolve the asset');
select is(pg_temp.em_actor(6),pg_temp.em_id(6),'second same-gym trainer identity is verified');
select ok(not public.exercise_media_set_archive(pg_temp.em_id(10),'trainer',pg_temp.em_key('current'),false),
  'same-gym trainer cannot restore another trainer asset');
select is(pg_temp.em_actor(3,true),pg_temp.em_id(3),'anonymous JWT retains a subject');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),false),
  'anonymous sign-in cannot retrieve an existing workout asset');
reset role;

select is((select count(*) from studio_private.workout_media_links),1::bigint,'snapshot index references one retained object');
update studio_private.exercise_media set expires_at=clock_timestamp()-interval '1 minute' where id=pg_temp.em_key('expiring');
set local role authenticated;
select is(pg_temp.em_actor(2),pg_temp.em_id(2),'trainer returns after a reservation expires');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_expired_path'),true),
  'expired reservation cannot accept another upload');
reset role;
set local role studio_exercise_media_verifier;
select set_config('test.exercise_media_expiry_result',
  studio_private.exercise_media_verify(pg_temp.em_id(10),pg_temp.em_key('expiring'),pg_temp.em_id(2),repeat('c',64),128)::text,true);
reset role;
select is(current_setting('test.exercise_media_expiry_result'),'false','expired reservation cannot be published');
update public.gym_members set status='revoked' where (gym_id,user_id)=(pg_temp.em_id(10),pg_temp.em_id(3));
set local role authenticated;
select is(pg_temp.em_actor(3),pg_temp.em_id(3),'revoked identity still has a valid subject');
select ok(not studio_private.exercise_media_storage_guard(current_setting('test.exercise_media_path'),false),'revocation closes object access');
reset role;
update public.gyms set status='suspended' where id=pg_temp.em_id(10);
set local role authenticated;
select is(pg_temp.em_actor(1),pg_temp.em_id(1),'suspended gym admin retains an Auth subject');
select is(public.exercise_media_asset(pg_temp.em_id(10),'gym_admin',pg_temp.em_key('current'),null),null,
  'suspended gym admins cannot read stored objects');
reset role;
select finish();
rollback;
