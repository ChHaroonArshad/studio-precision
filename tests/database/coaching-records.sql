begin;
create function pg_temp.cid(n int) returns uuid language sql immutable
  as $$ select ('74510000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.actor(n int,anonymous boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.cid(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.cid(n),'role','authenticated','is_anonymous',anonymous)::text,true);
end $$;
create function pg_temp.verify(ok boolean,detail text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception '%',detail; end if; end $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.cid(n),'coaching-fixture-'||n||'@example.test',now() from generate_series(1,6)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.cid(11),'Coaching fixture','coaching-fixture','active'),
  (pg_temp.cid(12),'Another coaching gym','coaching-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.cid(11),pg_temp.cid(1),'trainer','active'),(pg_temp.cid(11),pg_temp.cid(2),'trainer','active'),
  (pg_temp.cid(11),pg_temp.cid(3),'member','active'),(pg_temp.cid(11),pg_temp.cid(4),'member','active'),
  (pg_temp.cid(11),pg_temp.cid(5),'gym_admin','active'),(pg_temp.cid(12),pg_temp.cid(6),'trainer','active');
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.cid(21),pg_temp.cid(11),pg_temp.cid(3),'COACH-21','Linked fixture'),
  (pg_temp.cid(22),pg_temp.cid(11),pg_temp.cid(4),'COACH-22','Other fixture');
insert into public.trainer_assignments(id,gym_id,member_id,trainer_id) values
  (pg_temp.cid(31),pg_temp.cid(11),pg_temp.cid(21),pg_temp.cid(1)),
  (pg_temp.cid(32),pg_temp.cid(11),pg_temp.cid(22),pg_temp.cid(2));
insert into public.workout_templates(id,gym_id,author_id,name,notes) values(pg_temp.cid(41),pg_temp.cid(11),pg_temp.cid(1),'Coaching fixture routine','');
insert into public.workout_assignments(id,gym_id,member_id,template_id,template_revision,request_id,scheduled_on,timezone,title,notes,prescription) values
  (pg_temp.cid(42),pg_temp.cid(11),pg_temp.cid(21),pg_temp.cid(41),1,pg_temp.cid(43),current_date,'UTC','Coaching fixture workout','','[{}]');

set local role authenticated;
select pg_temp.actor(1);
do $$
declare g uuid:=pg_temp.cid(11); m uuid:=pg_temp.cid(21); w uuid:=pg_temp.cid(42);
begin
  perform pg_temp.verify(public.coaching_save(g,'trainer',m,null,'coaching',pg_temp.cid(51),null,0,'{"text":"Lower the prescribed effort."}')='saved','Assigned trainer could not save a note');
  perform pg_temp.verify(public.coaching_save(g,'trainer',m,w,'outcome',pg_temp.cid(52),null,0,'{"text":"Fixture outcome recorded."}')='saved','Workout outcome was denied');
  begin perform public.coaching_save(g,'trainer',m,null,'measurement',pg_temp.cid(53),null,0,'{"weight":"75"}');
    raise exception 'Trainer recorded a measurement without consent'; exception when insufficient_privilege then null; end;
  begin perform public.coaching_save(g,'trainer',pg_temp.cid(22),w,'outcome',pg_temp.cid(53),null,0,'{"text":"Attempt"}');
    raise exception 'Trainer forged a cross-member workout link'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.actor(3);
do $$
declare g uuid:=pg_temp.cid(11); w uuid:=pg_temp.cid(42);
begin
  perform pg_temp.verify(public.coaching_records(g,'member',null,null,null)#>>'{rows,0,content,text}'='Lower the prescribed effort.','Member could not read their coaching note');
  perform pg_temp.verify(public.coaching_records(g,'member',pg_temp.cid(22),null,null)->>'kind'='unavailable','Member saw another member');
  perform pg_temp.verify(public.coaching_save(g,'member',null,w,'workout_note',pg_temp.cid(54),null,0,'{"text":"Private fixture note."}')='saved','Private workout note could not be saved');
  perform pg_temp.verify(public.coaching_save(g,'member',null,null,'consent',pg_temp.cid(55),null,0,'{"allowed":true}')='saved','Member consent was not saved');
end $$;
select pg_temp.actor(1);
do $$
declare g uuid:=pg_temp.cid(11); m uuid:=pg_temp.cid(21); w uuid:=pg_temp.cid(42);
begin
  perform pg_temp.verify(jsonb_array_length(public.coaching_records(g,'trainer',m,w,null)->'rows')=1,'Private note leaked to trainer');
  perform pg_temp.verify(public.coaching_save(g,'trainer',m,null,'measurement',pg_temp.cid(56),null,0,'{"weight":"75","weight_unit":"kg"}')='saved','Authorized measurement failed');
  perform pg_temp.verify(public.coaching_save(g,'trainer',m,null,'measurement',pg_temp.cid(56),null,0,'{"weight":"75","weight_unit":"kg"}')='saved','Matching request was not idempotent');
  perform pg_temp.verify(public.coaching_save(g,'trainer',m,null,'measurement',pg_temp.cid(56),null,0,'{"weight":"80"}')='conflict','Changed replay was accepted');
  begin update studio_private.coaching_revisions set content='{}';
    raise exception 'Direct write permitted'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.actor(3);
do $$
declare g uuid:=pg_temp.cid(11); w uuid:=pg_temp.cid(42); id uuid;
begin
  select (r->>'record_id')::uuid into id from jsonb_array_elements(public.coaching_records(g,'member',null,w,null)->'rows') r where r->>'kind'='workout_note';
  perform pg_temp.verify(public.coaching_save(g,'member',null,w,'workout_note',pg_temp.cid(57),id,1,'{"text":"Shared fixture note.","share":true}')='saved','Explicit sharing failed');
  perform pg_temp.verify(public.coaching_save(g,'member',null,w,'workout_note',pg_temp.cid(58),id,1,'{"text":"Stale fixture note."}')='conflict','Stale revision accepted');
  perform pg_temp.verify(public.coaching_save(g,'member',null,null,'consent',pg_temp.cid(59),null,0,'{"allowed":false}')='saved','Consent could not be revoked');
end $$;
select pg_temp.actor(1);
select pg_temp.verify(jsonb_array_length(public.coaching_records(pg_temp.cid(11),'trainer',pg_temp.cid(21),pg_temp.cid(42),null)->'rows')=2,'Explicit note share was not visible');
select pg_temp.verify(jsonb_array_length(public.coaching_records(pg_temp.cid(11),'trainer',pg_temp.cid(21),null,null)->'rows')=1,'Measurements remain visible after consent revocation');
select pg_temp.actor(5);
do $$ begin perform public.coaching_records(pg_temp.cid(11),'trainer',pg_temp.cid(21),null,null);
  raise exception 'Gym Admin could read coaching content'; exception when insufficient_privilege then null; end $$;
select pg_temp.actor(6);
do $$ begin perform public.coaching_records(pg_temp.cid(11),'trainer',pg_temp.cid(21),null,null);
  raise exception 'Other tenant read coaching content'; exception when insufficient_privilege then null; end $$;
select pg_temp.actor(3,true);
do $$ begin perform public.coaching_records(pg_temp.cid(11),'member',null,null,null);
  raise exception 'Anonymous identity read coaching content'; exception when insufficient_privilege then null; end $$;
reset role;
update public.trainer_assignments set ended_at=clock_timestamp() where id=pg_temp.cid(31);
insert into public.trainer_assignments(id,gym_id,member_id,trainer_id) values(pg_temp.cid(33),pg_temp.cid(11),pg_temp.cid(21),pg_temp.cid(2));
set local role authenticated;
select pg_temp.actor(1);
select pg_temp.verify(public.coaching_records(pg_temp.cid(11),'trainer',pg_temp.cid(21),null,null)->>'kind'='unavailable','Former trainer retains access');
select pg_temp.actor(2);
select pg_temp.verify(jsonb_array_length(public.coaching_records(pg_temp.cid(11),'trainer',pg_temp.cid(21),pg_temp.cid(42),null)->'rows')=0,'New trainer inherited an old share');
select pg_temp.actor(3);
select pg_temp.verify(public.coaching_records(pg_temp.cid(11),'member',null,pg_temp.cid(42),null)#>>'{rows,0,shared}'='false','Old share is incorrectly shown as shared to new trainer');
reset role;
select pg_temp.verify((select count(*) from studio_private.coaching_revisions where kind='workout_note' and gym_id=pg_temp.cid(11))=2,
  'Workout revision history was not retained');
rollback;
