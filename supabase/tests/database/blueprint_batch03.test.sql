begin;
set local search_path=public,extensions,pg_catalog;
select plan(20);

select ok(not has_schema_privilege('studio_member_directory_reader','studio_private','CREATE'),'Directory role cannot create private objects');
select ok(not has_schema_privilege('studio_member_directory_reader','public','CREATE'),'Directory role cannot create public objects');
select ok(not pg_has_role('authenticated','studio_member_directory_reader','MEMBER'),'API user cannot assume directory ownership');
select ok(not has_any_column_privilege('studio_member_directory_reader','public.members','UPDATE'),'Directory role cannot write members');
select ok(not has_column_privilege('studio_member_directory_reader','public.members','user_id','SELECT'),'Directory role cannot read linked identity');
select ok(not has_column_privilege('studio_member_directory_reader','public.membership_assignments','price_minor','SELECT'),'Directory role cannot read plan prices');
select ok(not has_function_privilege('authenticated','studio_private.recognized_term_totals(uuid,uuid,uuid[])','EXECUTE'),'Authenticated API users cannot invoke the private aggregate');
select ok(not has_function_privilege('service_role','public.admin_member_finance(uuid,uuid,integer)','EXECUTE'),'No service role finance endpoint grant');
select ok(not has_function_privilege('service_role','public.staff_class_calendar(uuid,text,date,uuid)','EXECUTE'),'No service role calendar endpoint grant');
select ok(not has_function_privilege('service_role','public.admin_member_overview(uuid)','EXECUTE'),'No service role overview endpoint grant');

set local role anon;
select throws_ok($$select public.admin_member_directory(null,'{}',1)$$,'42501',null,'Signed-out member directory denied');
select throws_ok($$select public.admin_member_finance(null,null,1)$$,'42501',null,'Signed-out finance detail denied');
select throws_ok($$select public.admin_membership_register(null,'{}',1)$$,'42501',null,'Signed-out register denied');
select throws_ok($$select public.staff_class_calendar(null,'week',null,null)$$,'42501',null,'Signed-out staff calendar denied');
select throws_ok($$select public.admin_member_overview(null)$$,'42501',null,'Signed-out overview denied');
set local role authenticated;
select throws_ok($$select public.admin_member_directory(null,'{}',1)$$,'42501',null,'Authenticated role without tenant identity cannot read directory');
select throws_ok($$select public.admin_member_finance(null,null,1)$$,'42501',null,'Authenticated role without tenant identity cannot read finance detail');
select throws_ok($$select public.admin_membership_register(null,'{}',1)$$,'42501',null,'Authenticated role without tenant identity cannot read register');
select throws_ok($$select public.staff_class_calendar(null,'week',null,null)$$,'42501',null,'Authenticated role without tenant identity cannot read calendar');
select throws_ok($$select public.admin_member_overview(null)$$,'42501',null,'Authenticated role without tenant identity cannot read overview');
reset role;

select * from finish();
rollback;
