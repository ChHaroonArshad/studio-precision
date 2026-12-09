begin;
set local search_path=public,extensions,pg_catalog;
select plan(16);

select ok(not has_any_column_privilege('authenticated','auth.users','SELECT'),'No direct managed identity read');
select ok(not has_any_column_privilege('authenticated','studio_private.announcements','SELECT'),'No direct announcement read');
select ok(not has_any_column_privilege('authenticated','studio_private.announcements','UPDATE'),'No direct announcement mutation');
select ok(not has_schema_privilege('studio_announcement_writer','studio_private','CREATE'),'Announcement owner lacks schema DDL');
select ok(not pg_has_role('authenticated','studio_announcement_writer','MEMBER'),'API caller cannot assume announcement ownership');
select ok((select relrowsecurity from pg_class where oid='studio_private.announcements'::regclass),'Announcements have RLS');
select ok(not has_function_privilege('service_role','public.platform_user_directory(text,text,text,text,integer)','EXECUTE'),'No service-role directory endpoint grant');
select ok(not has_function_privilege('service_role','public.announcement_write(uuid,uuid,text,integer,jsonb)','EXECUTE'),'No service-role announcement endpoint grant');
select ok(not has_function_privilege('authenticated','studio_private.comm_membership_inserted()','EXECUTE'),'Membership trigger is not callable by API user');

set local role anon;
select throws_ok($$select public.platform_user_directory('','all','all','',1)$$,'42501',null,'Signed-out platform directory denied');
select throws_ok($$select public.announcement_board(null,'member','','all',1)$$,'42501',null,'Signed-out announcement board denied');
select throws_ok($$select public.membership_term_balance(null,null)$$,'42501',null,'Signed-out term balance denied');
set local role authenticated;
select throws_ok($$select public.platform_user_directory('','all','all','',1)$$,'42501',null,'A role without a signed operator identity cannot read accounts');
select throws_ok($$select public.announcement_board(null,'member','','all',1)$$,'42501',null,'A role without an authorized tenant identity cannot read announcements');
select throws_ok($$select public.announcement_write(null,null,'publish',1,'{}')$$,'42501',null,'An unverified Admin claim cannot publish announcements');
select throws_ok($$select public.membership_term_balance(null,null)$$,'42501',null,'An unverified Admin claim cannot read allocations');
reset role;

select * from finish();
rollback;
