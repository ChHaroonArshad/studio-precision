begin;
set local search_path=public,extensions,pg_catalog;
select plan(16);

select ok(not has_function_privilege('anon','public.admin_member_operations(uuid,uuid,text,integer)','EXECUTE'),'Signed-out callers lack the member operations endpoint');
select ok(not has_function_privilege('service_role','public.admin_member_operations(uuid,uuid,text,integer)','EXECUTE'),'Service role lacks the member operations endpoint');
select ok(not has_column_privilege('studio_member_directory_reader','public.payment_entries','memo','SELECT'),'The activity role cannot read private payment notes');
select ok(not has_column_privilege('studio_member_directory_reader','public.workout_assignments','notes','SELECT'),'The activities and workouts role cannot read private workout notes');
select ok(not has_function_privilege('authenticated','studio_private.snapshot_payment_recorder()','EXECUTE'),'Receipt snapshot trigger is private');
select ok(not has_column_privilege('authenticated','public.payment_entries','recorder_name','SELECT'),'Recorder identity cannot be read from the table by API callers');
select ok(not has_column_privilege('authenticated','public.payment_entries','recorder_name','UPDATE'),'An API caller cannot edit a recorder snapshot');
select ok(not has_column_privilege('authenticated','public.membership_assignments','purchased_benefits','INSERT'),'Only the authorized assignment operation supplies purchased benefits');
select ok(not has_column_privilege('authenticated','public.membership_assignments','purchased_benefits','UPDATE'),'An API caller cannot edit purchased benefits');
select ok(not has_column_privilege('authenticated','public.membership_plans','benefits','UPDATE'),'Published plan benefits cannot be edited through ordinary plan updates');
select ok((select relrowsecurity from pg_class where oid='studio_private.inbox_signals'::regclass),'Inbox counter rows are RLS protected');
select ok(not has_table_privilege('authenticated','studio_private.inbox_signals','UPDATE'),'API callers cannot write inbox counters');
select ok(not has_any_column_privilege('authenticated','studio_private.communication_events','SELECT'),'Raw persisted notification data remains private');
select ok(not studio_private.valid_membership_benefits(array[repeat('x',161)]),'Database rejects an excessively long plan benefit');
set local role authenticated;
select throws_ok($$select public.admin_member_operations(null,null,'activity',1)$$,'42501',null,'An authenticated role without active Admin identity is denied');
select is((select count(*) from studio_private.inbox_signals),0::bigint,'A role without an authenticated subject cannot read signals');
reset role;

select * from finish();
rollback;
