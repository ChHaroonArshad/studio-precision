begin;
create function pg_temp.hold_id(n int) returns uuid language sql immutable
as $$ select ('73260000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.hold_actor(n int,mfa boolean default true,age integer default 0) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.hold_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.hold_id(n),'role','authenticated','is_anonymous',false,
      'aal',case when mfa then 'aal2' else 'aal1' end,'amr',jsonb_build_array(jsonb_build_object(
        'method',case when mfa then 'totp' else 'password' end,'timestamp',floor(extract(epoch from statement_timestamp()))-age)))::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.hold_id(n),'hold-fixture-'||n||'@example.test',now() from generate_series(1,6)n;
insert into auth.mfa_factors(id,user_id,status,factor_type)
select gen_random_uuid(),pg_temp.hold_id(n),'verified','totp' from generate_series(1,2)n;
insert into studio_private.platform_operators(user_id,permissions,totp_verified_after) values
  (pg_temp.hold_id(1),array['overview','identity_directory','account_access'],0),
  (pg_temp.hold_id(2),array['overview','identity_directory'],0);
insert into public.gyms(id,name,slug,status) values
  (pg_temp.hold_id(11),'Hold fixture','hold-fixture','active'),(pg_temp.hold_id(12),'Other hold fixture','hold-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.hold_id(11),pg_temp.hold_id(3),'trainer','active'),(pg_temp.hold_id(12),pg_temp.hold_id(3),'trainer','active'),
  (pg_temp.hold_id(11),pg_temp.hold_id(4),'gym_admin','active'),(pg_temp.hold_id(11),pg_temp.hold_id(5),'member','active'),
  (pg_temp.hold_id(11),pg_temp.hold_id(6),'member','revoked'),(pg_temp.hold_id(11),pg_temp.hold_id(2),'member','active'),
  (pg_temp.hold_id(12),pg_temp.hold_id(5),'member','active');
insert into public.members(id,gym_id,user_id,member_number,full_name)
  values(pg_temp.hold_id(21),pg_temp.hold_id(11),pg_temp.hold_id(5),'HOLD-21','Hold member'),
    (pg_temp.hold_id(22),pg_temp.hold_id(12),pg_temp.hold_id(5),'HOLD-22','Other gym member');
insert into public.trainer_assignments(gym_id,member_id,trainer_id)
  values(pg_temp.hold_id(11),pg_temp.hold_id(21),pg_temp.hold_id(3)),(pg_temp.hold_id(12),pg_temp.hold_id(22),pg_temp.hold_id(3));
insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id) values
  (pg_temp.hold_id(31),pg_temp.hold_id(11),'Class one','',30,6,pg_temp.hold_id(3)),
  (pg_temp.hold_id(32),pg_temp.hold_id(12),'Class two','',30,6,pg_temp.hold_id(3));
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity) values
  (pg_temp.hold_id(41),pg_temp.hold_id(11),pg_temp.hold_id(31),pg_temp.hold_id(3),'Coach','Class one','','UTC',now()+interval '2 days',now()+interval '2 days 30 minutes',6),
  (pg_temp.hold_id(42),pg_temp.hold_id(12),pg_temp.hold_id(32),pg_temp.hold_id(3),'Coach','Class two','','UTC',now()+interval '2 days',now()+interval '2 days 30 minutes',6);
insert into public.class_bookings(id,gym_id,session_id,member_id,request_id) values
  (pg_temp.hold_id(51),pg_temp.hold_id(11),pg_temp.hold_id(41),pg_temp.hold_id(21),pg_temp.hold_id(61)),
  (pg_temp.hold_id(52),pg_temp.hold_id(12),pg_temp.hold_id(42),pg_temp.hold_id(22),pg_temp.hold_id(62));

set local role authenticated;
select pg_temp.hold_actor(2);
do $$ begin
  perform platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(3),true,null,'policy_review');
  raise exception 'Read-only operator suspended access';
exception when insufficient_privilege then null; end $$;
select pg_temp.hold_actor(1,false);
do $$ begin
  perform platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(3),true,null,'policy_review');
  raise exception 'AAL1 operator suspended access';
exception when insufficient_privilege then null; end $$;
select pg_temp.hold_actor(1,true,601);
do $$ begin
  if platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(3),true,null,'policy_review')<>'step_up'
    then raise exception 'Stale MFA permitted a suspension'; end if;
end $$;
select pg_temp.hold_actor(1);
do $$
declare g uuid:=pg_temp.hold_id(11); coach uuid:=pg_temp.hold_id(3); data jsonb;
begin
  if platform_account_access(g,pg_temp.hold_id(4),true,null,'policy_review')<>'last_admin' then raise exception 'Last Admin could be suspended'; end if;
  if platform_account_access(g,pg_temp.hold_id(2),true,null,'policy_review')<>'protected' then raise exception 'Operator target was not protected'; end if;
  if platform_account_access(g,pg_temp.hold_id(6),false,1,'access_restored')<>'stale' then raise exception 'Ordinary revocation could be restored'; end if;
  if platform_account_access(g,coach,true,null,'policy_review')<>'updated' then raise exception 'Authorized suspension failed'; end if;
  data:=platform_user_directory('hold-fixture-3','all','all','hold-fixture',1);
  if not (data#>'{0,memberships}') @> jsonb_build_array(jsonb_build_object('gym_id',g,'suspension_revision',1))
    then raise exception 'Authoritative hold revision was not projected'; end if;
end $$;
select pg_temp.hold_actor(3,false);
do $$ begin
  if studio_private.has_active_gym_access(pg_temp.hold_id(11),'trainer')
    or not studio_private.has_active_gym_access(pg_temp.hold_id(12),'trainer')
    then raise exception 'Hold was bypassed or crossed gym boundaries'; end if;
end $$;
reset role;
do $$ begin
  if exists(select from public.class_bookings where id in (pg_temp.hold_id(51),pg_temp.hold_id(52)) and cancelled_at is not null)
    or exists(select from public.class_sessions where id in (pg_temp.hold_id(41),pg_temp.hold_id(42)) and cancelled_at is not null)
    then raise exception 'A trainer hold cancelled a class or released confirmed bookings'; end if;
end $$;
set local role authenticated;
select pg_temp.hold_actor(1);
do $$ begin
  if platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(3),false,49,'access_restored')<>'stale'
    then raise exception 'Stale suspension revision could be restored'; end if;
  if platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(3),false,1,'access_restored')<>'updated'
    then raise exception 'Authorized restoration failed'; end if;
  if platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(5),true,null,'client_request')<>'updated'
    then raise exception 'Member suspension failed'; end if;
end $$;
reset role;
-- A separate authorized membership write invalidates the saved hold fingerprint.
update public.gym_members set status='revoked' where (gym_id,user_id)=(pg_temp.hold_id(11),pg_temp.hold_id(5));
set local role authenticated;
select pg_temp.hold_actor(1);
do $$ begin
  if platform_account_access(pg_temp.hold_id(11),pg_temp.hold_id(5),false,1,'access_restored')<>'stale'
    then raise exception 'Restoration silently replaced another membership decision'; end if;
end $$;
reset role;
do $$ begin
  if (select ended_at from public.trainer_assignments where gym_id=pg_temp.hold_id(11) and trainer_id=pg_temp.hold_id(3)) is null
    or not exists(select from public.trainer_assignments where gym_id=pg_temp.hold_id(12) and trainer_id=pg_temp.hold_id(3) and ended_at is null)
    or not exists(select from public.class_bookings where id=pg_temp.hold_id(51) and cancellation_reason='membership_revoked' and cancelled_at is not null)
    or not exists(select from public.class_bookings where id=pg_temp.hold_id(52) and cancelled_at is null)
    or (select count(*) from studio_private.platform_audit where gym_id=pg_temp.hold_id(11)
      and action in ('account_suspended','account_restored'))<>3
    or (select banned_until from auth.users where id=pg_temp.hold_id(3)) is not null
    then raise exception 'Hold history, assignment revocation, or Auth isolation diverged'; end if;
end $$;
rollback;
