begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public, pg_catalog;
select plan(66);

insert into auth.users (id,email)
select ('71010000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, 'trainer-qa-' || n || '@example.test'
from generate_series(1,10) as n;
insert into public.profiles (id,full_name,phone)
select id, 'Trainer fixture ' || right(id::text,2), 'Synthetic private number' from auth.users where id::text like '71010000-%';
insert into public.gyms (id,name,slug,status) values
  ('71020000-0000-4000-8000-000000000001','Trainers A','trainer-qa-a','active'),
  ('71020000-0000-4000-8000-000000000002','Trainers B','trainer-qa-b','active'),
  ('71020000-0000-4000-8000-000000000003','Trainers C','trainer-qa-c','suspended');
insert into public.gym_members (gym_id,user_id,role,status)
select ('71020000-0000-4000-8000-' || lpad(gym::text,12,'0'))::uuid,
  ('71010000-0000-4000-8000-' || lpad(actor::text,12,'0'))::uuid, role,status
from (values (1,1,'gym_admin','active'),(1,2,'trainer','active'),(1,3,'trainer','active'),
  (1,4,'trainer','revoked'),(1,5,'member','active'),(2,6,'trainer','active'),(2,7,'gym_admin','active'),
  (1,8,'gym_admin','revoked'),(3,9,'gym_admin','active'),(3,10,'trainer','active')) as fixture(gym,actor,role,status);
insert into public.members (id,gym_id,full_name,member_number,status)
select ('71030000-0000-4000-8000-' || lpad(member::text,12,'0'))::uuid,
  ('71020000-0000-4000-8000-' || lpad(gym::text,12,'0'))::uuid, name, 'TR-' || member, status
from (values (1,1,'Alpha athlete','active'),(2,1,'Bravo athlete','active'),(3,1,'Archived athlete','archived'),
  (4,2,'Foreign athlete','active'),(5,3,'Suspended athlete','active'),(6,1,'Unassigned athlete','active')) as fixture(member,gym,name,status);
insert into public.trainer_assignments (gym_id,member_id,trainer_id) values
  ('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000002','71010000-0000-4000-8000-000000000003'),
  ('71020000-0000-4000-8000-000000000002','71030000-0000-4000-8000-000000000004','71010000-0000-4000-8000-000000000006'),
  ('71020000-0000-4000-8000-000000000003','71030000-0000-4000-8000-000000000005','71010000-0000-4000-8000-000000000010');

select ok((select relrowsecurity from pg_class where oid='public.trainer_assignments'::regclass),'assignment table has RLS');
select ok(not has_any_column_privilege('authenticated','public.trainer_assignments','SELECT,INSERT,UPDATE')
  and not has_table_privilege('authenticated','public.trainer_assignments','DELETE')
  and not has_any_column_privilege('service_role','public.trainer_assignments','SELECT,INSERT,UPDATE'), 'API roles have no raw assignment rights');
select ok(not has_column_privilege('studio_trainer_directory_reader','public.profiles','phone','SELECT')
  and not has_column_privilege('studio_trainer_directory_reader','public.members','user_id','SELECT')
  and not has_column_privilege('studio_trainer_assignment_writer','public.trainer_assignments','trainer_id','UPDATE')
  and not has_column_privilege('studio_trainer_assignment_writer','public.trainer_assignments','assigned_at','UPDATE')
  and not has_table_privilege('studio_trainer_assignment_writer','public.trainer_assignments','DELETE'),'restricted roles have narrow read and end-only privileges');
select ok(not pg_has_role('authenticated','studio_trainer_directory_reader','MEMBER')
  and not pg_has_role('authenticated','studio_trainer_assignment_writer','MEMBER')
  and not has_schema_privilege('studio_trainer_directory_reader','studio_private','CREATE')
  and not has_schema_privilege('studio_trainer_assignment_writer','studio_private','CREATE'),'API callers cannot assume function owners or modify private schema');
select ok(not pg_has_role('authenticated','studio_trainer_lifecycle_writer','MEMBER')
  and not has_function_privilege('authenticated','studio_private.end_trainer_assignments_on_ineligibility()','EXECUTE')
  and not has_any_column_privilege('authenticated','studio_private.trainer_assignment_fences','SELECT,INSERT,UPDATE'), 'lifecycle and serialization remain private to database operations');
select ok(not has_any_column_privilege('studio_trainer_lifecycle_writer','public.trainer_assignments','INSERT')
  and not has_column_privilege('studio_trainer_lifecycle_writer','public.trainer_assignments','assigned_at','UPDATE')
  and not has_table_privilege('studio_trainer_lifecycle_writer','public.trainer_assignments','DELETE'),'lifecycle can close rows but cannot create, rewrite or remove history');
select ok((select not prosecdef and proconfig=array['search_path=""'] from pg_proc where oid='public.change_trainer_assignment(uuid,uuid,uuid,uuid)'::regprocedure)
  and (select prosecdef and proconfig=array['search_path=""'] and pg_get_userbyid(proowner)='studio_trainer_assignment_writer'
    from pg_proc where oid='studio_private.change_trainer_assignment(uuid,uuid,uuid,uuid)'::regprocedure),'write wrapper and definer pin the search path');
select throws_ok($$insert into public.trainer_assignments (gym_id,member_id,trainer_id) values
  ('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000004','71010000-0000-4000-8000-000000000002')$$,'23503',null,'member foreign key includes the tenant');
select throws_ok($$insert into public.trainer_assignments (gym_id,member_id,trainer_id) values
  ('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000006')$$,'23503',null,'trainer foreign key includes the tenant');

set local role authenticated;
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is(auth.uid(),'71010000-0000-4000-8000-000000000001'::uuid,'admin claim is effective');
select is((select count(*) from public.trainer_roster('71020000-0000-4000-8000-000000000001')),3::bigint,'admin sees active and revoked trainers only in their gym');
select is((select count(*) from public.trainer_roster('71020000-0000-4000-8000-000000000001',p_active_only=>true)),2::bigint,'assignment choices exclude revoked trainers');
select is((select trainer_name from public.trainer_roster('71020000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000002')),'Trainer fixture 02','admin sees the scoped trainer name');
select is((select count(*) from public.trainer_roster('71020000-0000-4000-8000-000000000002')),0::bigint,'admin cannot read another roster');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000002')),0::bigint,'admin cannot read another gym assignment');
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000002','71030000-0000-4000-8000-000000000004',null,null)$$,'42501',null,'admin cannot target another gym in the write RPC');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000006',null),'not_eligible','foreign trainer is rejected');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000004','71010000-0000-4000-8000-000000000002',null),'not_eligible','foreign member is rejected');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000003','71010000-0000-4000-8000-000000000002',null),'not_eligible','archived member is rejected');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000004',null),'not_eligible','revoked trainer is rejected');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000005',null),'not_eligible','non-trainer membership is rejected');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000002',null),'assigned','authorized initial assignment');
select is((select member_count from public.trainer_roster('71020000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000002')),1::bigint,'roster counts assigned members');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000003',null),'conflict','stale create cannot overwrite active trainer');
select throws_ok($$update public.trainer_assignments set assigned_at=now()$$,'42501',null,'authenticated callers cannot forge timestamps');
select throws_ok($$delete from public.trainer_assignments$$,'42501',null,'authenticated callers cannot delete history');
select throws_ok($$insert into public.trainer_assignments default values$$,'42501',null,'authenticated callers cannot bypass the RPC');
select set_config('studio_test.assignment', (select assignment_id::text from public.trainer_assignment_members(
  '71020000-0000-4000-8000-000000000001', p_member_id=>'71030000-0000-4000-8000-000000000001')),true) is not null;
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000002',current_setting('studio_test.assignment')::uuid),'unchanged','resaving the same trainer does not add history');

set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000002';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select is(auth.uid(),'71010000-0000-4000-8000-000000000002'::uuid,'trainer claim is effective');
select is((select array_agg(full_name) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),array['Alpha athlete'],'trainer sees only current assigned member');
select ok((select trainer_id is null and trainer_name is null and trainer_status is null from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),'trainer does not receive admin-only roster fields');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_query=>'TR-1')),1::bigint,'trainer can search by member number');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_query=>'%')),0::bigint,'search treats wildcard characters literally');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_member_id=>'71030000-0000-4000-8000-000000000002')),0::bigint,'trainer cannot forge a different trainer member detail');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_history=>true)),0::bigint,'trainer cannot request history');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_trainer_id=>'71010000-0000-4000-8000-000000000003')),0::bigint,'trainer cannot impersonate another trainer in the read RPC');
select is((select count(*) from public.trainer_roster('71020000-0000-4000-8000-000000000001')),0::bigint,'trainer cannot inspect the admin roster');
select is((select count(id) from public.members),0::bigint,'trainer has no general customer table visibility');
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,null)$$,'42501',null,'trainer cannot end assignments');

set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001','71010000-0000-4000-8000-000000000003',current_setting('studio_test.assignment')::uuid),'assigned','reassignment changes the primary trainer');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_history=>true)),1::bigint,'reassignment keeps previous history');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,current_setting('studio_test.assignment')::uuid),'conflict','stale end cannot terminate a newer assignment');
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,
  (select assignment_id from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_member_id=>'71030000-0000-4000-8000-000000000001'))),'ended','admin ends the current assignment');
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001',p_history=>true,p_member_id=>'71030000-0000-4000-8000-000000000001')),2::bigint,'both historical terms remain after ending');

set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000005';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000005","role":"authenticated","is_anonymous":false}';
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),0::bigint,'members have no access to training assignment RPC');
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,null)$$,'42501',null,'member writes denied');
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000008';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000008","role":"authenticated","is_anonymous":false}';
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,null)$$,'42501',null,'revoked admin denied');
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000009';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000009","role":"authenticated","is_anonymous":false}';
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000003','71030000-0000-4000-8000-000000000005',null,null)$$,'42501',null,'suspended gym admin denied');
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000010';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000010","role":"authenticated","is_anonymous":false}';
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000003')),0::bigint,'suspended gym trainer cannot see their assigned customer');
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":true}';
select is((select count(*) from public.trainer_roster('71020000-0000-4000-8000-000000000001')),0::bigint,'anonymous Auth JWT cannot read admin roster');
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,null)$$,'42501',null,'anonymous Auth JWT cannot write');
set local role anon;
select throws_ok($$select * from public.trainer_roster('71020000-0000-4000-8000-000000000001')$$,'42501',null,'signed-out requests have no roster execute grant');
select throws_ok($$select * from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')$$,'42501',null,'signed-out requests have no view execute grant');
select throws_ok($$select public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000001',null,null)$$,'42501',null,'signed-out requests have no write execute grant');

reset role;
select ok(not has_function_privilege('service_role','public.change_trainer_assignment(uuid,uuid,uuid,uuid)','EXECUTE')
  and not has_function_privilege('service_role','public.trainer_assignment_members(uuid,uuid,uuid,boolean,text,integer,integer)','EXECUTE'),'service role receives no assignment RPC access');
select ok((select old.ended_at = replacement.assigned_at from public.trainer_assignments old join public.trainer_assignments replacement
  on replacement.gym_id=old.gym_id and replacement.member_id=old.member_id and replacement.id<>old.id
  where old.id=current_setting('studio_test.assignment')::uuid),'replacement begins exactly when the previous assignment ends');
update public.gym_members set status='revoked' where gym_id='71020000-0000-4000-8000-000000000001' and user_id='71010000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000003';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false}';
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),0::bigint,'revoking access immediately hides a previously assigned member');
reset role;
select is((select count(*) from public.trainer_assignments where member_id='71030000-0000-4000-8000-000000000002' and ended_at is not null),1::bigint,'revocation closes the assignment in the same transaction');
update public.gym_members set status='active' where gym_id='71020000-0000-4000-8000-000000000001' and user_id='71010000-0000-4000-8000-000000000003';
set local role authenticated;
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),0::bigint,'restoring Trainer membership does not reopen ended assignments');
reset role;
set local role authenticated;
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000001';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is(public.change_trainer_assignment('71020000-0000-4000-8000-000000000001','71030000-0000-4000-8000-000000000002','71010000-0000-4000-8000-000000000003',null),'assigned','Gym Admin can explicitly assign the restored trainer');
set local request.jwt.claim.sub='71010000-0000-4000-8000-000000000003';
set local "request.jwt.claims"='{"sub":"71010000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false}';
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),1::bigint,'fresh assignment restores access to the intended member');
reset role;
update public.members set status='archived' where id='71030000-0000-4000-8000-000000000002';
set local role authenticated;
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),0::bigint,'archiving the member hides their assignment');
reset role;
update public.members set status='active' where id='71030000-0000-4000-8000-000000000002';
set local role authenticated;
select is((select count(*) from public.trainer_assignment_members('71020000-0000-4000-8000-000000000001')),0::bigint,'restoring a member does not reopen ended assignments');
reset role;
select is((select count(*) from public.trainer_assignments where member_id='71030000-0000-4000-8000-000000000002' and ended_at is not null),2::bigint,'both lifecycle endings preserve their assignment history');
select is((select count(*) from public.trainer_assignments where gym_id='71020000-0000-4000-8000-000000000002' and ended_at is null),1::bigint,'lifecycle actions did not modify another gym');
select ok((select bool_and(ended_at >= assigned_at) from public.trainer_assignments where member_id='71030000-0000-4000-8000-000000000002'),'both preserved periods have consistent boundaries');
select * from finish();
rollback;
