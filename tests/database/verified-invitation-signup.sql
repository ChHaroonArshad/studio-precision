begin;
create function pg_temp.signup_id(n int) returns uuid language sql immutable
  as $$ select ('69810000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.signup_actor(n int,method text default 'password') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.signup_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.signup_id(n),'role','authenticated',
      'is_anonymous',false,'amr',jsonb_build_array(jsonb_build_object('method',method)))::text,true);
end $$;
create function pg_temp.signup_hash(value text) returns text language sql immutable
  as $$ select encode(sha256(convert_to(value,'UTF8')),'hex') $$;

insert into auth.users(id,email,email_confirmed_at) values
  (pg_temp.signup_id(1),'verified-invite@example.test',null),
  (pg_temp.signup_id(2),'wrong-invite@example.test',now());
insert into public.gyms(id,name,slug,status)
  values(pg_temp.signup_id(11),'Invited signup fixture','synthetic-invited-signup','active');
insert into public.members(id,gym_id,member_number,full_name)
  values(pg_temp.signup_id(12),pg_temp.signup_id(11),'SIGNUP-12','Unlinked attendee');
insert into studio_private.tenant_invitations(id,gym_id,email,role,member_id,token_digest,expires_at)
  values(pg_temp.signup_id(21),pg_temp.signup_id(11),'verified-invite@example.test','member',pg_temp.signup_id(12),
    pg_temp.signup_hash(repeat('a',64)),now()+interval '20 minutes'),
  (pg_temp.signup_id(22),pg_temp.signup_id(11),'wrong-invite@example.test','trainer',null,
    pg_temp.signup_hash(repeat('e',64)),now()-interval '1 minute');

-- The earlier two-session fixture enables the switch in its own committed setup.
update studio_private.local_onboarding_switch set enabled=false;
set local role anon;
do $$ begin
  if public.prepare_tenant_invitation_signup(repeat('a',64),'verified-invite@example.test','Guest',pg_temp.signup_hash(repeat('b',64))) then
    raise exception 'Default-off signup gate was bypassed'; end if;
end $$;
reset role;
update studio_private.local_onboarding_switch set enabled=true;
set local role anon;
do $$ begin
  if public.prepare_tenant_invitation_signup(repeat('a',64),'wrong-invite@example.test','Guest',pg_temp.signup_hash(repeat('b',64)))
    or public.prepare_tenant_invitation_signup(repeat('e',64),'wrong-invite@example.test','Guest',pg_temp.signup_hash(repeat('b',64)))
    or public.prepare_tenant_invitation_signup(repeat('a',64),'verified-invite@example.test','   ',pg_temp.signup_hash(repeat('b',64)))
    then raise exception 'Invalid invitation context approved'; end if;
  if not public.prepare_tenant_invitation_signup(repeat('a',64),'VERIFIED-INVITE@example.test','Invited member',pg_temp.signup_hash(repeat('b',64)))
    then raise exception 'Intended invited recipient could not start signup'; end if;
  if not public.prepare_tenant_invitation_signup(repeat('a',64),'verified-invite@example.test','Invited member',pg_temp.signup_hash(repeat('c',64)))
    then raise exception 'The recipient could not restart verification'; end if;
  begin
    perform public.finish_tenant_invitation_signup(repeat('c',64));
    raise exception 'Signed-out completion was accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role authenticated;
select pg_temp.signup_actor(1);
do $$ begin
  begin
    perform public.finish_tenant_invitation_signup(repeat('c',64));
    raise exception 'Unverified identity accepted an invitation';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.signup_actor(2);
do $$ begin
  if public.finish_tenant_invitation_signup(repeat('c',64)) is distinct from 'unavailable'
    then raise exception 'A different verified identity used the signup challenge'; end if;
  begin
    perform studio_private.accept_tenant_invitation_digest(pg_temp.signup_hash(repeat('a',64)),'Guest');
    raise exception 'Direct digest-based acceptance was exposed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  if exists(select from public.gym_members where gym_id=pg_temp.signup_id(11)) then
    raise exception 'Preparation granted membership before verification'; end if;
end $$;
update auth.users set email_confirmed_at=now() where id=pg_temp.signup_id(1);
update studio_private.tenant_invitations set revoked_at=now() where id=pg_temp.signup_id(21);
set local role authenticated;
select pg_temp.signup_actor(1);
do $$ begin
  if public.finish_tenant_invitation_signup(repeat('c',64)) is distinct from 'unavailable'
    then raise exception 'Revoked invitation granted access after verification'; end if;
end $$;
reset role;
update studio_private.tenant_invitations set revoked_at=null where id=pg_temp.signup_id(21);
set local role authenticated;
select pg_temp.signup_actor(1,'recovery');
do $$ begin
  begin
    perform public.finish_tenant_invitation_signup(repeat('c',64));
    raise exception 'A recovery session accepted a tenant invitation';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.signup_actor(1);
do $$ begin
  if public.finish_tenant_invitation_signup(repeat('b',64)) is distinct from 'unavailable' then
    raise exception 'An old browser challenge remained usable'; end if;
  if public.finish_tenant_invitation_signup(repeat('c',64)) is distinct from 'accepted'
    then raise exception 'Verified signup did not accept the scoped invitation'; end if;
  if public.finish_tenant_invitation_signup(repeat('c',64)) is distinct from 'already_accepted'
    then raise exception 'Verified signup replay was not idempotent'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.gym_members where gym_id=pg_temp.signup_id(11)
    and user_id=pg_temp.signup_id(1) and role='member')<>1
    or (select user_id from public.members where id=pg_temp.signup_id(12)) is distinct from pg_temp.signup_id(1)
    or (select count(*) from studio_private.onboarding_audit where target_id=pg_temp.signup_id(21) and action='tenant_invitation_accepted')<>1
    or has_table_privilege('anon','studio_private.tenant_invitation_signup','SELECT')
    or has_column_privilege('studio_invitation_signup_writer','public.gym_members','role','INSERT')
    or has_schema_privilege('studio_invitation_signup_writer','public','CREATE')
    then raise exception 'Provisioning, audit or grants differ from the invitation'; end if;
end $$;
rollback;
