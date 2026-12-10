-- Disposable PostgreSQL fixtures, using the same JWT claims as the Data API.
begin;

insert into auth.users(id,email,is_anonymous)
select ('67500000-0000-4000-8000-00000000000'||i)::uuid,'workload-'||i||'@example.test',i=6 from generate_series(1,6) i;
insert into public.gyms(id,name,slug,status) values
 ('67500000-0000-4000-8000-000000000011','Workload East','workload-east','active'),
 ('67500000-0000-4000-8000-000000000012','Workload West','workload-west','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values
 ('67500000-0000-4000-8000-000000000011','Asia/Karachi','USD','[null,null,null,null,null,null,null]'),
 ('67500000-0000-4000-8000-000000000012','UTC','USD','[null,null,null,null,null,null,null]');
insert into public.profiles(id,full_name) values
 ('67500000-0000-4000-8000-000000000002','Aster Trainer'),
 ('67500000-0000-4000-8000-000000000003','Birch Trainer'),
 ('67500000-0000-4000-8000-000000000005','Foreign Trainer');
insert into public.gym_members(gym_id,user_id,role,status) values
 ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000001','gym_admin','active'),
 ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000002','trainer','active'),
 ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000003','trainer','active'),
 ('67500000-0000-4000-8000-000000000012','67500000-0000-4000-8000-000000000004','gym_admin','active'),
 ('67500000-0000-4000-8000-000000000012','67500000-0000-4000-8000-000000000005','trainer','active'),
 ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000006','gym_admin','active');
insert into public.members(id,gym_id,member_number,full_name)
select ('67500000-0000-4000-8000-00000000002'||i)::uuid,'67500000-0000-4000-8000-000000000011',
 'QA-WORKLOAD-'||i,'Workload member '||i from generate_series(1,2) i;
insert into public.trainer_assignments(gym_id,member_id,trainer_id,assigned_at,ended_at) values
 ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000021','67500000-0000-4000-8000-000000000002','2026-01-08 20:00+00',null),
 ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000022','67500000-0000-4000-8000-000000000002','2026-01-09 20:00+00','2026-01-10 15:00+00');
insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id) values
 ('67500000-0000-4000-8000-000000000031','67500000-0000-4000-8000-000000000011','Workload class','',40,8,'67500000-0000-4000-8000-000000000002'),
 ('67500000-0000-4000-8000-000000000032','67500000-0000-4000-8000-000000000012','Unrelated class','',40,8,'67500000-0000-4000-8000-000000000005');
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity,cancelled_at)
select ('67500000-0000-4000-8000-00000000004'||v.id)::uuid,typ.gym_id,typ.id,
 ('67500000-0000-4000-8000-00000000000'||v.trainer)::uuid,'Synthetic instructor',typ.title,'','UTC',
 v.starts::timestamptz,v.ends::timestamptz,v.capacity,v.cancelled::timestamptz
from (values
 ('1','2','1','2026-01-09 19:00+00','2026-01-09 19:40+00',8,null),
 ('2','2','1','2026-01-10 11:00+00','2026-01-10 12:00+00',5,'2026-01-10 05:00+00'),
 ('3','2','1','2026-01-09 18:45+00','2026-01-09 19:00+00',8,null),
 ('4','2','1','2026-01-10 19:00+00','2026-01-10 19:40+00',8,null),
 ('5','3','1','2026-01-10 13:00+00','2026-01-10 13:45+00',10,null),
 ('6','5','2','2026-01-10 14:00+00','2026-01-10 14:40+00',8,null)
) v(id,trainer,typ,starts,ends,capacity,cancelled)
join public.class_types typ on typ.id=('67500000-0000-4000-8000-00000000003'||v.typ)::uuid;
insert into public.class_bookings(gym_id,session_id,member_id,request_id,booked_at,cancelled_at,cancellation_reason)
select '67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000041',
 ('67500000-0000-4000-8000-00000000002'||i)::uuid,gen_random_uuid(),'2026-01-09 15:00+00',
 case when i=2 then '2026-01-09 16:00+00'::timestamptz end,case when i=2 then 'member_request' end
 from generate_series(1,2) i;
insert into public.workout_templates(id,gym_id,author_id,name,notes) values
 ('67500000-0000-4000-8000-000000000051','67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000002','Recorded prescription','');
insert into public.workout_assignments(gym_id,member_id,template_id,template_revision,request_id,scheduled_on,timezone,title,notes,prescription,assigned_at,completed_at)
values ('67500000-0000-4000-8000-000000000011','67500000-0000-4000-8000-000000000021','67500000-0000-4000-8000-000000000051',
 1,gen_random_uuid(),'2026-01-10','Asia/Karachi','Recorded prescription','','[{}]','2026-01-09 20:00+00','2026-01-10 16:00+00');

set local role authenticated;
select set_config('request.jwt.claim.sub','67500000-0000-4000-8000-000000000001',true),
  set_config('request.jwt.claims','{"sub":"67500000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}',true);
do $admin$
declare
  gym constant uuid:='67500000-0000-4000-8000-000000000011';
  foreign_gym constant uuid:='67500000-0000-4000-8000-000000000012';
  coach constant uuid:='67500000-0000-4000-8000-000000000002';
  chosen date:='2026-01-10';
  report jsonb;
  first_row jsonb;
begin
  report:=public.trainer_workload_report(gym,chosen,chosen,null,0);
  first_row:=report#>'{rows,0}';
  if jsonb_array_length(report->'rows')<>2 or report->>'timezone'<>'Asia/Karachi' or
    not (first_row @> '{"trainer_name":"Aster Trainer","scheduled":2,"completed":1,"cancelled":1,"scheduled_minutes":100,
    "completed_minutes":40,"capacity":8,"bookings":2,"held":1,"workouts_issued":1,"workouts_completed":1,
    "current_members":1,"assignments_started":1,"assignments_ended":1,"assignments_at_close":1}'::jsonb) then
    raise exception 'Unexpected local-boundary or metric counts %',report;
  end if;
  if not (report#>'{rows,1}' @> '{"trainer_name":"Birch Trainer","scheduled":1,"completed":1,"bookings":0,"capacity":10}'::jsonb) then
    raise exception 'The second trainer scope was mixed';
  end if;
  if public.trainer_workload_report(gym,chosen,chosen,coach,0)#>'{rows,0}' is distinct from first_row then
    raise exception 'Selected trainer disagrees with comparison rows';
  end if;
  if public.trainer_workload_report(gym,'2025-12-31','2025-12-31',coach,0)#>'{rows,0}' @>
    '{"scheduled":0,"completed":0,"current_members":1,"assignments_at_close":0,"workouts_issued":0}'::jsonb is not true then
    raise exception 'An empty period fabricated records or changed the current roster count';
  end if;
  if public.trainer_workload_report(gym,chosen,chosen,'67500000-0000-4000-8000-000000000005',0)->>'kind'<>'trainer_unavailable' then
    raise exception 'Cross-tenant selected trainer was disclosed';
  end if;
  begin
    perform public.trainer_workload_report(foreign_gym,chosen,chosen,null,0);
    raise exception 'Cross-tenant report succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.trainer_workload_report(gym,chosen,'2099-01-01',null,0);
    raise exception 'Future report period was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.trainer_workload_report(gym,chosen,chosen,null,1);
    raise exception 'Invalid page offset was accepted';
  exception when invalid_parameter_value then null;
  end;
end
$admin$;

reset role;
update public.gym_members set status='revoked' where user_id='67500000-0000-4000-8000-000000000002';
set local role authenticated;
do $revoked$
begin
  if public.trainer_workload_report('67500000-0000-4000-8000-000000000011','2026-01-10','2026-01-10',
    '67500000-0000-4000-8000-000000000002',0)#>'{rows,0}' @>
    '{"trainer_status":"revoked","current_members":0,"assignments_at_close":1,"scheduled":2}'::jsonb is not true then
    raise exception 'Revocation modified historical metrics or left current access';
  end if;
end
$revoked$;

do $denials$
declare i integer; who uuid;
begin
  foreach i in array array[3,4,6] loop
    who:=('67500000-0000-4000-8000-00000000000'||i)::uuid;
    perform set_config('request.jwt.claim.sub',who::text,true),
      set_config('request.jwt.claims',jsonb_build_object('sub',who,'role','authenticated','is_anonymous',i=6)::text,true);
    begin
      perform public.trainer_workload_report('67500000-0000-4000-8000-000000000011','2026-01-10','2026-01-10',null,0);
      raise exception 'Unauthorized report succeeded';
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$denials$;
reset role;
do $grants$
begin
  if has_function_privilege('anon','public.trainer_workload_report(uuid,date,date,uuid,integer)','EXECUTE')
    or has_function_privilege('service_role','public.trainer_workload_report(uuid,date,date,uuid,integer)','EXECUTE')
    or has_column_privilege('studio_report_reader','public.workout_assignments','prescription','SELECT')
    or has_schema_privilege('studio_report_reader','studio_private','CREATE') then
    raise exception 'Unexpected public access or private reader privilege';
  end if;
end
$grants$;

rollback;
