begin;
create function pg_temp.pid(n int) returns uuid language sql immutable
  as $$ select ('74520000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.actor(n int,mfa boolean default true,age integer default 0) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.pid(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.pid(n),'role','authenticated','is_anonymous',false,
      'aal',case when mfa then 'aal2' else 'aal1' end,'amr',jsonb_build_array(jsonb_build_object(
        'method',case when mfa then 'totp' else 'password' end,'timestamp',floor(extract(epoch from statement_timestamp()))-age)))::text,true);
end $$;
create function pg_temp.verify(ok boolean,detail text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception '%',detail; end if; end $$;
select set_config('studio_test.registration_baseline',(select count(*)::text from auth.users where not is_anonymous and deleted_at is null),true);
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
  select pg_temp.pid(n),'identity-fixture-'||n||'@example.test',now(),n=7 from generate_series(1,7)n;
insert into auth.mfa_factors(id,user_id,status,factor_type)
  select gen_random_uuid(),pg_temp.pid(n),'verified','totp' from generate_series(1,3)n;
insert into studio_private.platform_operators(user_id,permissions,totp_verified_after) values
  (pg_temp.pid(1),array['overview','identity_directory','identity_suspend','owner_identity','support_notes','account_access'],0),
  (pg_temp.pid(2),array['overview','identity_directory'],0),(pg_temp.pid(3),array['overview','support_notes'],0);
insert into public.gyms(id,name,slug,status) values
  (pg_temp.pid(11),'Identity fixture','identity-fixture','active'),(pg_temp.pid(12),'Other identity gym','identity-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.pid(11),pg_temp.pid(4),'gym_admin','active'),
  (pg_temp.pid(11),pg_temp.pid(5),'trainer','active'),(pg_temp.pid(12),pg_temp.pid(5),'trainer','active'),
  (pg_temp.pid(11),pg_temp.pid(6),'member','active');
insert into public.profiles(id,full_name) values (pg_temp.pid(4),'Verified fixture owner'),(pg_temp.pid(5),'Held fixture profile');
insert into studio_private.owner_provisions(actor_id,gym_id) values(pg_temp.pid(4),pg_temp.pid(11));
set local role authenticated;
select pg_temp.actor(2);
select pg_temp.verify(public.platform_registered_count()=current_setting('studio_test.registration_baseline')::bigint+6,
  'Registrations duplicated gym memberships or included anonymous identities');
do $$ begin perform public.platform_identity_control(pg_temp.pid(5),0,true,'policy_review');
  raise exception 'Directory capability can suspend identity'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.platform_gym_support(pg_temp.pid(11));
  raise exception 'Directory capability can see support context'; exception when insufficient_privilege then null; end $$;
select pg_temp.actor(1,true,601);
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(5),0,true,'policy_review')='step_up','Stale MFA suspended an identity');
select pg_temp.actor(1);
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(1),0,true,'policy_review')='protected','Operator could suspend self');
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(2),0,true,'policy_review')='protected','Operator could suspend a peer');
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(4),0,true,'policy_review')='last_admin','Last gym administrator was not protected');
select pg_temp.verify(public.platform_gym_support(pg_temp.pid(11))#>>'{owner,full_name}'='Verified fixture owner','Authoritative owner was not visible');
select pg_temp.verify(public.platform_gym_support(pg_temp.pid(12))->'owner'='null','Unverified owner was inferred');
select pg_temp.verify(public.platform_add_support_note(pg_temp.pid(11),pg_temp.pid(21),'Fixture follow-up.') and
  public.platform_add_support_note(pg_temp.pid(11),pg_temp.pid(21),'Fixture follow-up.'),'Support write or retry failed');
select pg_temp.verify(not public.platform_add_support_note(pg_temp.pid(11),pg_temp.pid(21),'Different text.'),'Conflicting retry changed support note');
select pg_temp.actor(3);
select pg_temp.verify(public.platform_gym_support(pg_temp.pid(11))->'owner'='null','Notes capability exposed owner email');
select pg_temp.verify(jsonb_array_length(public.platform_gym_support(pg_temp.pid(11))->'notes')=1,'Support notes were duplicated or denied');
select pg_temp.actor(1);
select pg_temp.verify(public.platform_account_access(pg_temp.pid(12),pg_temp.pid(5),true,null,'policy_review')='updated','Gym hold fixture failed');
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(5),0,true,'policy_review')='updated','Identity-wide suspension failed');
select pg_temp.actor(5,false);
select pg_temp.verify(not public.application_account_available()
  and not studio_private.has_active_gym_access(pg_temp.pid(11),'trainer')
  and not studio_private.has_active_gym_access(pg_temp.pid(12),'trainer')
  and not exists(select from public.profiles where id=pg_temp.pid(5)),'Existing session can read global or tenant data after hold');
select pg_temp.actor(1);
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(5),0,false,'access_restored')='stale','Stale revision restored identity');
select pg_temp.verify(public.platform_identity_control(pg_temp.pid(5),1,false,'access_restored')='updated','Authorized restoration failed');
select pg_temp.actor(5,false);
select pg_temp.verify(public.application_account_available() and studio_private.has_active_gym_access(pg_temp.pid(11),'trainer')
  and not studio_private.has_active_gym_access(pg_temp.pid(12),'trainer'),'Restoration cleared an independent gym hold');
reset role;
select pg_temp.verify((select count(*) from studio_private.platform_identity_events where user_id=pg_temp.pid(5))=2,'Identity history was not preserved');
select pg_temp.verify((select count(*) from studio_private.platform_audit where actor_id=pg_temp.pid(1) and action in
  ('application_access_suspended','application_access_restored'))=2,'Identity audit was not appended');
select pg_temp.verify((select count(*) from auth.users where id=pg_temp.pid(5) and banned_until is null)=1,'Managed Auth was modified');
select pg_temp.verify(not has_function_privilege('anon','public.application_account_available()','execute')
  and not has_table_privilege('authenticated','studio_private.platform_support_notes','select'),'Anonymous RPC or direct support read granted');
rollback;
