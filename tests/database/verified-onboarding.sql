begin;
create function pg_temp.onboarding_actor(n integer, method text default 'password') returns void language plpgsql as $$
declare actor text:='67900000-0000-4000-8000-00000000000'||n;
begin
  perform set_config('request.jwt.claim.sub',actor,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','is_anonymous',false,
      'amr',jsonb_build_array(jsonb_build_object('method',method)))::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
select ('67900000-0000-4000-8000-00000000000'||n)::uuid,'onboarding-'||n||'@example.test',
  case when n<>2 then now() end from generate_series(1,7) n;
insert into public.gyms(id,name,slug,status) values
 ('67900000-0000-4000-8000-000000000011','East gym','onboarding-east-fixture','active'),
 ('67900000-0000-4000-8000-000000000012','West gym','onboarding-west-fixture','active');
insert into public.gym_members(gym_id,user_id,role,status) values
 ('67900000-0000-4000-8000-000000000011','67900000-0000-4000-8000-000000000003','gym_admin','active'),
 ('67900000-0000-4000-8000-000000000012','67900000-0000-4000-8000-000000000007','gym_admin','active');
insert into public.members(id,gym_id,member_number,full_name) values
 ('67900000-0000-4000-8000-000000000021','67900000-0000-4000-8000-000000000011','ONBOARD-1','East walk-in'),
 ('67900000-0000-4000-8000-000000000022','67900000-0000-4000-8000-000000000012','ONBOARD-1','West walk-in');

set local role authenticated;
select pg_temp.onboarding_actor(1);
do $$ begin
  if public.provision_verified_owner('Owner','Owner gym','owner-gym-fixture','UTC','USD',true)->>'kind' <> 'disabled'
    then raise exception 'Owner provisioning must be disabled by default'; end if;
end $$;
reset role;
update studio_private.local_onboarding_switch set enabled=true;
set local role authenticated;
do $owners$
declare first uuid; second uuid;
begin
  perform pg_temp.onboarding_actor(2);
  begin
    perform public.provision_verified_owner('Owner','Owner gym','owner-gym-fixture','UTC','USD',true);
    raise exception 'Unverified owner was accepted';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.onboarding_actor(1,'recovery');
  begin
    perform public.provision_verified_owner('Owner','Owner gym','owner-gym-fixture','UTC','USD',true);
    raise exception 'Recovery session was accepted';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.onboarding_actor(1);
  first:=(public.provision_verified_owner('Owner','Owner gym','owner-gym-fixture','UTC','USD',true)->>'gym')::uuid;
  second:=(public.provision_verified_owner('Owner changed','Other gym','another-gym-fixture','UTC','USD',true)->>'gym')::uuid;
  if first is null or first is distinct from second then raise exception 'Owner provisioning did not replay safely'; end if;
  perform pg_temp.onboarding_actor(3);
  if public.provision_verified_owner('Other','New','existing-role-fixture','UTC','USD',true)->>'kind' <> 'conflict'
    then raise exception 'An existing tenant identity bypassed review'; end if;
  perform pg_temp.onboarding_actor(5);
  if public.provision_verified_owner('Other','New','owner-gym-fixture','UTC','USD',true)->>'kind' <> 'conflict'
    then raise exception 'A duplicate slug bypassed review'; end if;
end
$owners$;

do $invitations$
declare
  east constant uuid:='67900000-0000-4000-8000-000000000011';
  west_member constant uuid:='67900000-0000-4000-8000-000000000022';
  east_member constant uuid:='67900000-0000-4000-8000-000000000021';
  first_invite constant uuid:='67900000-0000-4000-8000-000000000031';
  next_invite constant uuid:='67900000-0000-4000-8000-000000000032';
  third_invite constant uuid:='67900000-0000-4000-8000-000000000033';
  token text:=repeat('1',64);
  second text:=repeat('2',64);
  third text:=repeat('3',64);
  expected text:='onboarding-4@example.test';
begin
  perform pg_temp.onboarding_actor(3);
  if public.manage_tenant_invitation(east,first_invite,null,expected,'gym_admin',null,repeat('a',64),'issue')<>'invalid'
    or public.manage_tenant_invitation(east,first_invite,null,expected,'member',west_member,repeat('a',64),'issue')<>'conflict'
    then raise exception 'Forged role or member was accepted'; end if;
  if public.manage_tenant_invitation(east,first_invite,null,expected,'member',east_member,encode(sha256(convert_to(token,'UTF8')),'hex'),'issue')<>'issued'
    then raise exception 'Member invitation was not generated'; end if;
  if public.manage_tenant_invitation(east,next_invite,first_invite,null,null,null,encode(sha256(convert_to(second,'UTF8')),'hex'),'resend')<>'issued'
    then raise exception 'Resend failed'; end if;
  if public.list_tenant_invitations(east)::text like '%token_digest%' then raise exception 'List exposed a token digest'; end if;
  perform pg_temp.onboarding_actor(5);
  if public.accept_tenant_invitation(second,'Wrong account')<>'unavailable' then raise exception 'Wrong email was accepted'; end if;
  perform pg_temp.onboarding_actor(4);
  if public.accept_tenant_invitation(token,'Member owner')<>'unavailable' then raise exception 'Resend did not revoke the first token'; end if;
  if public.accept_tenant_invitation(second,'Member owner')<>'accepted' then raise exception 'Intended member could not accept'; end if;
  if public.accept_tenant_invitation(second,'Member owner')<>'already_accepted' then raise exception 'Replay was not safe'; end if;
  perform pg_temp.onboarding_actor(3);
  if public.manage_tenant_invitation(east,third_invite,null,'onboarding-6@example.test','trainer',null,encode(sha256(convert_to(third,'UTF8')),'hex'),'issue')<>'issued'
    then raise exception 'Trainer invitation not issued'; end if;
  perform pg_temp.onboarding_actor(7);
  begin
    perform public.manage_tenant_invitation(east,third_invite,third_invite,null,null,null,null,'revoke');
    raise exception 'Foreign gym admin revoked a tenant invitation';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.onboarding_actor(6);
  if public.accept_tenant_invitation(third,'Trainer owner')<>'accepted' then raise exception 'Trainer could not join'; end if;
end
$invitations$;

reset role;
insert into studio_private.tenant_invitations(id,gym_id,email,role,token_digest,expires_at)
values('67900000-0000-4000-8000-000000000034','67900000-0000-4000-8000-000000000011','onboarding-5@example.test',
 'trainer',encode(sha256(convert_to(repeat('4',64),'UTF8')),'hex'),clock_timestamp()-interval '1 second');
set local role authenticated;
do $$ begin
  perform pg_temp.onboarding_actor(5);
  if public.accept_tenant_invitation(repeat('4',64),'Expired trainer')<>'expired' then raise exception 'Expired invitation was accepted'; end if;
  perform pg_temp.onboarding_actor(3);
  if public.manage_tenant_invitation('67900000-0000-4000-8000-000000000011',null,
    '67900000-0000-4000-8000-000000000034',null,null,null,null,'revoke')<>'revoked' then raise exception 'Authorized revoke failed'; end if;
  perform pg_temp.onboarding_actor(5);
  if public.accept_tenant_invitation(repeat('4',64),'Revoked trainer')<>'unavailable' then raise exception 'Revoked invitation was accepted'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.gyms where slug='owner-gym-fixture')<>1
    or not exists(select 1 from public.members where id='67900000-0000-4000-8000-000000000021' and user_id='67900000-0000-4000-8000-000000000004')
    or not exists(select 1 from public.gym_members where user_id='67900000-0000-4000-8000-000000000006' and role='trainer')
    or has_table_privilege('authenticated','studio_private.tenant_invitations','SELECT')
    or has_function_privilege('anon','public.accept_tenant_invitation(text,text)','EXECUTE')
    then raise exception 'Onboarding records or grants failed verification'; end if;
end $$;
rollback;
