begin;
set local search_path=public,extensions,pg_catalog;
select plan(14);
select ok(not has_function_privilege('anon','public.member_workspace_schedule(uuid)','EXECUTE'),'Anonymous API cannot call Member schedule');
select ok(not has_function_privilege('service_role','public.member_workspace_balance(uuid)','EXECUTE'),'Service role cannot read the Member balance RPC');
select ok(not has_function_privilege('anon','public.admin_term_allocations(uuid,uuid,integer)','EXECUTE'),'Anonymous API cannot read term allocations');
select ok(not has_function_privilege('service_role','public.attendance_frequency(uuid,date,date,uuid,integer)','EXECUTE'),'Service role cannot call attendance frequency');
select ok(not has_column_privilege('authenticated','public.workout_templates','updated_at','UPDATE'),'No direct recency timestamp updates');
select ok((select pg_get_userbyid(proowner)='studio_class_operator' and prosecdef
  from pg_proc where oid='studio_private.member_workspace_schedule(uuid)'::regprocedure),'Member schedule uses the restricted class operator');
select ok((select pg_get_userbyid(proowner)='studio_payment_operator' and prosecdef
  from pg_proc where oid='studio_private.admin_term_allocations(uuid,uuid,integer)'::regprocedure),'Allocation reads use the restricted payment role');
select ok((select pg_get_userbyid(proowner)='studio_report_reader' and prosecdef
  from pg_proc where oid='studio_private.attendance_frequency(uuid,date,date,uuid,integer)'::regprocedure),'Attendance frequency uses the restricted reporting role');
select ok(not has_schema_privilege('studio_report_reader','studio_private','CREATE'),'Report reader cannot create private objects');
select ok(not has_schema_privilege('studio_payment_operator','studio_private','CREATE'),'Payment operator cannot create private objects');
set local role authenticated;
select throws_ok($$select public.member_workspace_schedule(null)$$,'42501',null,'Missing identity cannot read a schedule');
select throws_ok($$select public.member_workspace_balance(null)$$,'42501',null,'Missing identity cannot read a balance');
select throws_ok($$select public.admin_term_allocations(null,null,1)$$,'42501',null,'Missing identity cannot read an allocation');
select throws_ok($$select public.attendance_frequency(null,current_date,current_date,null,1)$$,'42501',null,'Missing identity cannot run a report');
reset role;
select * from finish();
rollback;
