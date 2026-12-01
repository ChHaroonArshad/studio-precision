begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions,public,pg_catalog;
select no_plan();

create function pg_temp.wid(group_id integer, number integer) returns uuid language sql immutable
as $$select ('810' || group_id || '0000-0000-4000-8000-' || lpad(number::text,12,'0'))::uuid$$;
create function pg_temp.actor(number integer, anonymous boolean default false) returns uuid language plpgsql
as $$begin
  perform set_config('request.jwt.claim.sub',pg_temp.wid(1,number)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.wid(1,number),'role','authenticated','is_anonymous',anonymous)::text,true);
  return auth.uid();
end$$;
create function pg_temp.items(exercise uuid, target integer default 8) returns jsonb language sql immutable
as $$select jsonb_build_array(jsonb_build_object('exercise_id',exercise,'sets',1,'target',target,'rest_seconds',45,'weight_kg','12.50','notes','Slow descent'))$$;
create function pg_temp.uid(key text) returns uuid language sql stable
as $$select current_setting('workout.' || key)::uuid$$;
create function pg_temp.local_today() returns date language sql stable
as $$select (statement_timestamp() at time zone 'Pacific/Kiritimati')::date$$;

insert into auth.users(id,email) select pg_temp.wid(1,n),'workouts-qa-'||n||'@example.test' from generate_series(1,8) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.wid(2,1),'Workout A','workout-qa-a','active'),(pg_temp.wid(2,2),'Workout B','workout-qa-b','active'),
  (pg_temp.wid(2,3),'Workout C','workout-qa-c','suspended');
insert into public.gym_members(gym_id,user_id,role,status)
select pg_temp.wid(2,gym),pg_temp.wid(1,person),role,'active' from (values
  (1,1,'gym_admin'),(1,2,'trainer'),(1,3,'member'),(1,4,'member'),(1,5,'trainer'),(2,6,'trainer'),(3,7,'trainer')) f(gym,person,role);
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
values (pg_temp.wid(2,1),'Pacific/Kiritimati','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,full_name,member_number,status) values
  (pg_temp.wid(3,1),pg_temp.wid(2,1),pg_temp.wid(1,3),'Workout Alpha','WO-1','active'),
  (pg_temp.wid(3,2),pg_temp.wid(2,1),pg_temp.wid(1,4),'Workout Bravo','WO-2','active'),
  (pg_temp.wid(3,3),pg_temp.wid(2,2),null,'Foreign member','WO-3','active');
insert into public.trainer_assignments(gym_id,member_id,trainer_id) values
  (pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.wid(1,2));
insert into public.exercises(id,gym_id,name,instructions,muscle_group,equipment,kind) values
  (pg_temp.wid(4,2),pg_temp.wid(2,2),'Foreign exercise','Control your breath','Core','None','timed');

select is((select count(*) from pg_class where relrowsecurity and relnamespace='public'::regnamespace and relname in
  ('exercises','workout_templates','workout_template_items','workout_assignments','workout_set_logs')),5::bigint,'all five workout relations have RLS');
select ok(not pg_has_role('authenticated','studio_workout_operator','MEMBER')
  and not has_schema_privilege('studio_workout_operator','studio_private','CREATE')
  and not (select rolbypassrls or rolcanlogin from pg_roles where rolname='studio_workout_operator'),'operator is isolated, restricted and subject to RLS');
select ok(not has_function_privilege('anon','public.log_workout(uuid,uuid,integer,integer,integer,numeric,boolean)','EXECUTE')
  and not has_function_privilege('service_role','public.schedule_workout(uuid,uuid,uuid,integer,date,uuid,uuid)','EXECUTE')
  and not has_function_privilege('authenticated','studio_private.workout_lock(uuid)','EXECUTE'),'mutation grants exclude anonymous, service, and direct locks');
select ok(not has_column_privilege('authenticated','public.workout_assignments','request_id','SELECT')
  and not has_column_privilege('studio_workout_operator','public.workout_assignments','prescription','UPDATE')
  and not has_any_column_privilege('studio_workout_operator','public.workout_set_logs','UPDATE')
  and not has_table_privilege('studio_workout_operator','public.workout_assignments','DELETE'),'request keys and immutable data are protected');

set local role authenticated;
select is(pg_temp.actor(2),pg_temp.wid(1,2),'Trainer claim is effective');
select throws_ok($$select public.save_exercise(pg_temp.wid(2,1),'Malformed','Instructions','Core','None','reps','https://example.test/a.png',null)$$,'23514',null,'images require an approved reference');
select throws_ok($$select public.save_exercise(pg_temp.wid(2,1),'Malformed','Instructions','Core','None','reps',null,'https://example.test/a')$$,'23514',null,'raw video URLs cannot be stored');
select is(public.save_exercise(pg_temp.wid(2,1),'  Goblet squat  ','Brace before lowering','Quadriceps','Dumbbell','reps','studio-floor','AbCdEf123_-'),'saved','Trainer can save a valid exercise');
select set_config('workout.exercise',(select id::text from public.exercises where name='Goblet squat'),true) is not null;
select throws_ok($$select public.save_exercise(pg_temp.wid(2,1),'goblet SQUAT','Instructions','Core','None','reps',null,null)$$,'23505',null,'normalized exercise names are unique');
select is((select count(id) from public.exercises where gym_id=pg_temp.wid(2,2)),0::bigint,'foreign exercise cannot be read');
select throws_ok($$select public.save_exercise(pg_temp.wid(2,2),'Foreign','Instructions','Core','None','reps',null,null)$$,'42501',null,'foreign exercise cannot be created');
select throws_ok($$select public.save_workout_template(pg_temp.wid(2,1),null,null,'Cross gym','',pg_temp.items(pg_temp.wid(4,2)))$$,'22023',null,'foreign exercise cannot be inserted into a template');
select throws_ok($$select public.save_workout_template(pg_temp.wid(2,1),null,null,'Invalid reps','',pg_temp.items(pg_temp.uid('exercise'),1000))$$,'22023',null,'reps cannot exceed their shorter limit');
select is(public.save_workout_template(pg_temp.wid(2,1),null,null,'Full Body','Brace on every set',pg_temp.items(pg_temp.uid('exercise'))),'saved','Trainer creates reusable template and ordered prescription');
select set_config('workout.template',(select id::text from public.workout_templates where name='Full Body'),true) is not null;
select throws_ok($$select public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,2),pg_temp.uid('template'),1,pg_temp.local_today(),null,pg_temp.wid(5,1))$$,'42501',null,'Trainer cannot schedule for an unassigned member');
select throws_ok($$select public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,3),pg_temp.uid('template'),1,pg_temp.local_today(),null,pg_temp.wid(5,1))$$,'42501',null,'Trainer cannot forge a cross-gym member link');
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),1,pg_temp.local_today()-1,null,pg_temp.wid(5,1)),'invalid_date','schedule uses the gym-local day');
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),1,pg_temp.local_today(),null,pg_temp.wid(5,1)),'scheduled','Trainer schedules a workout for their current member');
select set_config('workout.initial',(select id::text from public.workout_assignments),true) is not null;
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),1,pg_temp.local_today(),null,pg_temp.wid(5,1)),'unchanged','exact scheduling retry is idempotent');
select throws_ok($$select public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),1,pg_temp.local_today(),null,pg_temp.wid(5,2))$$,'23505',null,'second open workout for the same date is denied');
select is(public.save_workout_template(pg_temp.wid(2,1),pg_temp.uid('template'),1,'Edited Full Body','Edited notes',pg_temp.items(pg_temp.uid('exercise'),10)),'saved','Trainer can edit their own template');
select is(public.save_workout_template(pg_temp.wid(2,1),pg_temp.uid('template'),1,'Stale title','',pg_temp.items(pg_temp.uid('exercise'))),'conflict','stale edit cannot overwrite template');
select is((select title||'/'||(prescription->0->>'target') from public.workout_assignments),'Full Body/8','existing prescription remains an immutable snapshot');
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),1,pg_temp.local_today()+1,null,pg_temp.wid(5,2)),'stale_template','scheduling verifies version of the template selected in the form');
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),2,pg_temp.local_today()+1,null,pg_temp.wid(5,2)),'scheduled','Trainer can schedule a future session');
select set_config('workout.future',(select id::text from public.workout_assignments where scheduled_on=pg_temp.local_today()+1),true) is not null;
select is((select timezone from public.workout_assignments where id=pg_temp.uid('initial')),'Pacific/Kiritimati','assignment stores its timezone');
select throws_ok($$select public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),2,pg_temp.local_today(),pg_temp.uid('future'),pg_temp.wid(5,3))$$,'23505',null,'conflicting replacement rolls back');
select ok((select ended_at is null from public.workout_assignments where id=pg_temp.uid('future')),'failed replacement leaves the previous assignment open');
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),2,pg_temp.local_today()+2,pg_temp.uid('future'),pg_temp.wid(5,3)),'scheduled','replacement closes previous record and preserves both');
select is(public.schedule_workout(pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.uid('template'),2,pg_temp.local_today()+3,pg_temp.uid('future'),pg_temp.wid(5,4)),'conflict','stale replacement cannot create a second successor');
select set_config('workout.replacement',(select id::text from public.workout_assignments where replaces_id=pg_temp.uid('future')),true) is not null;
select throws_ok($$select public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),1,1,8,12.5,false)$$,'42501',null,'Trainer cannot log or complete for a Member');
select throws_ok($$update public.workout_assignments set prescription='[]'$$,'42501',null,'direct prescription rewrites are denied');
select throws_ok($$insert into public.workout_set_logs default values$$,'42501',null,'direct performance insertion is denied');

select is(pg_temp.actor(3),pg_temp.wid(1,3),'Member claim is effective');
select is((select count(id) from public.workout_assignments),3::bigint,'Member can see current and historical personal workouts');
select is((select count(id) from public.exercises),0::bigint,'Member cannot read staff exercise library');
select is((select count(id) from public.workout_templates),0::bigint,'Member cannot read unpublished templates');
select throws_ok($$select public.end_workout(pg_temp.wid(2,1),pg_temp.uid('initial'))$$,'42501',null,'Member cannot end a workout through the staff RPC');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('replacement'),1,1,10,null,false),'upcoming','Member cannot log before scheduled local date');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),null,null,null,null,true),'sets_remaining','completion requires every prescribed set');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),1,2,8,null,false),'invalid_set','Member cannot add unprescribed sets');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),1,1,7,12.50,false),'logged','Member records performed reps and exact weight');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),1,1,7,12.50,false),'unchanged','exact set retry is idempotent');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),1,1,8,12.50,false),'conflict','conflicting retry cannot rewrite recorded work');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),null,null,null,null,true),'completed','Member completes their own workout');
select is(public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),null,null,null,null,true),'unchanged','completion can be retried without modifying history');
select is((select performed from public.workout_set_logs),7,'original performed reps survived conflict and completion');
select throws_ok($$delete from public.workout_set_logs$$,'42501',null,'Member cannot delete performance history');

select is(pg_temp.actor(4),pg_temp.wid(1,4),'Another Member claim is effective');
select is((select count(id) from public.workout_assignments),0::bigint,'unrelated Member cannot see workout history');
select is((select count(position) from public.workout_set_logs),0::bigint,'unrelated Member cannot see performance logs');
select throws_ok($$select public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),1,1,1,null,false)$$,'42501',null,'unrelated Member cannot log into another workout');
select is(pg_temp.actor(5),pg_temp.wid(1,5),'Unassigned Trainer claim is effective');
select is((select count(id) from public.workout_assignments),0::bigint,'unassigned Trainer has no workout visibility');
select is(public.save_workout_template(pg_temp.wid(2,1),pg_temp.uid('template'),2,'Forged edit','',pg_temp.items(pg_temp.uid('exercise'))),'conflict','Trainer cannot overwrite another author’s template');

select is(pg_temp.actor(1),pg_temp.wid(1,1),'Admin claim is effective');
select is((select count(id) from public.workout_assignments),3::bigint,'Gym Admin oversees own gym workouts');
select is(public.end_workout(pg_temp.wid(2,1),pg_temp.uid('replacement')),'ended','Gym Admin can end an open assignment');
select throws_ok($$select public.save_workout_template(pg_temp.wid(2,1),null,null,'Admin template','',pg_temp.items(pg_temp.uid('exercise')))$$,'42501',null,'Gym Admin cannot author Trainer templates');
select is(public.save_exercise(pg_temp.wid(2,1),'Wall sit','Keep back neutral','Quads','Wall','timed',null,null),'saved','Gym Admin can add a timed exercise');
select set_config('workout.timed',(select id::text from public.exercises where name='Wall sit'),true) is not null;
select is(pg_temp.actor(2),pg_temp.wid(1,2),'Trainer claim is effective before editing order');
select is(public.save_workout_template(pg_temp.wid(2,1),pg_temp.uid('template'),2,'Mixed circuit','',
  pg_temp.items(pg_temp.uid('timed'),120) || pg_temp.items(pg_temp.uid('exercise'))),'saved','template accepts ordered timed and repetition exercises');
select is((select array_agg(exercise_id order by position) from public.workout_template_items where template_id=pg_temp.uid('template')),
  array[pg_temp.uid('timed'),pg_temp.uid('exercise')],'prescription retains builder order');
select is((select jsonb_array_length(prescription) from public.workout_assignments where id=pg_temp.uid('initial')),1,'new exercises do not change completed prescriptions');

reset role;
update public.gym_members set status='revoked' where gym_id=pg_temp.wid(2,1) and user_id=pg_temp.wid(1,2);
set local role authenticated;
select is(pg_temp.actor(2),pg_temp.wid(1,2),'Revoked Trainer token remains authenticated');
select is((select count(id) from public.workout_assignments),0::bigint,'revocation immediately hides workouts');
select is((select count(id) from public.exercises),0::bigint,'revoked Trainer cannot see the exercise library');
reset role;
update public.gym_members set status='active' where gym_id=pg_temp.wid(2,1) and user_id=pg_temp.wid(1,2);
set local role authenticated;
select is((select count(id) from public.workout_assignments),0::bigint,'restored role does not restore ended Trainer access');
reset role;
insert into public.trainer_assignments(gym_id,member_id,trainer_id) values (pg_temp.wid(2,1),pg_temp.wid(3,1),pg_temp.wid(1,5));
set local role authenticated;
select is(pg_temp.actor(5),pg_temp.wid(1,5),'New Trainer claim is effective');
select is((select count(position) from public.workout_set_logs),1::bigint,'explicit reassignment lets the new Trainer see member progress');
reset role;
update public.members set status='archived' where id=pg_temp.wid(3,1);
set local role authenticated;
select is((select count(position) from public.workout_set_logs),0::bigint,'archival immediately hides progress from Trainer');
select is(pg_temp.actor(3),pg_temp.wid(1,3),'Archived Member claim is effective');
select is((select count(id) from public.workout_assignments),0::bigint,'archived Member cannot read workouts');
reset role;
update public.members set status='active' where id=pg_temp.wid(3,1);
update public.gyms set status='suspended' where id=pg_temp.wid(2,1);
set local role authenticated;
select is((select count(id) from public.workout_assignments),0::bigint,'gym suspension hides even linked Member history');
select throws_ok($$select public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),null,null,null,null,true)$$,'42501',null,'suspended gym denies Member writes');
select is(pg_temp.actor(8),pg_temp.wid(1,8),'Outsider claim is effective');
select is((select count(id) from public.workout_assignments),0::bigint,'outsider cannot see assignments');
select is(pg_temp.actor(6),pg_temp.wid(1,6),'Other gym Trainer claim is effective');
select is((select count(id) from public.workout_assignments),0::bigint,'other gym Trainer cannot read assignments or logs');
select is(pg_temp.actor(6,true),pg_temp.wid(1,6),'Supabase anonymous Auth token still has a sub');
select is((select count(id) from public.exercises),0::bigint,'Supabase anonymous Auth identity cannot read its gym library');
select throws_ok($$select public.save_exercise(pg_temp.wid(2,2),'Denied','Instructions','Core','None','reps',null,null)$$,'42501',null,'Supabase anonymous Auth identity cannot write');
set local role anon;
select throws_ok($$select id from public.workout_assignments$$,'42501',null,'unverified API caller has no assignment grants');
select throws_ok($$select public.log_workout(pg_temp.wid(2,1),pg_temp.uid('initial'),null,null,null,null,true)$$,'42501',null,'unverified API caller cannot execute completion RPC');
reset role;

select * from finish();
rollback;
