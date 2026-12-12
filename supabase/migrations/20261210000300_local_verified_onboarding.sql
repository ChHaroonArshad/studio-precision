-- Deliberately off after every migration replay. Only an isolated fixture administrator enables this.
create table studio_private.local_onboarding_switch (
  singleton boolean primary key check (singleton), enabled boolean not null default false
);
insert into studio_private.local_onboarding_switch(singleton) values(true);
create table studio_private.owner_provisions (
  actor_id uuid primary key references auth.users(id) on delete restrict,
  gym_id uuid not null unique references public.gyms(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp()
);
create table studio_private.tenant_invitations (
  id uuid primary key,
  gym_id uuid not null references public.gyms(id) on delete restrict,
  email text not null check (email=lower(btrim(email)) and length(email) between 3 and 254),
  role text not null check (role in ('member','trainer')),
  member_id uuid,
  token_digest text not null unique check (token_digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default clock_timestamp()+interval '48 hours',
  created_at timestamptz not null default clock_timestamp(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  foreign key (gym_id,member_id) references public.members(gym_id,id) on delete restrict,
  check (role='member' or member_id is null),
  check ((accepted_at is null)=(accepted_by is null)),
  check (accepted_at is null or revoked_at is null)
);
create unique index tenant_invitation_one_pending on studio_private.tenant_invitations(gym_id,email)
  where accepted_at is null and revoked_at is null;
create index tenant_invitation_listing on studio_private.tenant_invitations(gym_id,created_at desc,id);

create table studio_private.onboarding_audit (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  target_id uuid not null,
  action text not null check (action in ('owner_provisioned','tenant_invitation_issued','tenant_invitation_resent','tenant_invitation_revoked','tenant_invitation_accepted')),
  occurred_at timestamptz not null default clock_timestamp()
);
alter table studio_private.local_onboarding_switch enable row level security;
alter table studio_private.owner_provisions enable row level security;
alter table studio_private.tenant_invitations enable row level security;
alter table studio_private.onboarding_audit enable row level security;
revoke all on studio_private.local_onboarding_switch,studio_private.owner_provisions,studio_private.tenant_invitations,
  studio_private.onboarding_audit from public,anon,authenticated,service_role;

create role studio_local_onboarding_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_local_onboarding_writer to current_user with inherit false,set true;
grant usage,create on schema studio_private to studio_local_onboarding_writer;
grant usage on schema public to studio_local_onboarding_writer;
grant execute on function studio_private.platform_identity(),studio_private.platform_lock(),
  studio_private.is_gym_timezone(text),studio_private.valid_gym_opening_hours(jsonb) to studio_local_onboarding_writer;
grant studio_tenant_policy_reader,studio_operation_budget_writer to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text),
  studio_private.consume_operation_budget(text) to studio_local_onboarding_writer;
revoke studio_tenant_policy_reader,studio_operation_budget_writer from current_user;

grant select(enabled) on studio_private.local_onboarding_switch to studio_local_onboarding_writer;
grant select(actor_id,gym_id),insert(actor_id,gym_id) on studio_private.owner_provisions to studio_local_onboarding_writer;
grant select, insert(id,gym_id,email,role,member_id,token_digest), update(accepted_at,accepted_by,revoked_at)
  on studio_private.tenant_invitations to studio_local_onboarding_writer;
grant insert(gym_id,actor_id,target_id,action) on studio_private.onboarding_audit to studio_local_onboarding_writer;
grant select(id,status),insert(id,name,slug,status) on public.gyms to studio_local_onboarding_writer;
grant select(gym_id,user_id,role),insert(gym_id,user_id,role,status) on public.gym_members to studio_local_onboarding_writer;
grant insert(gym_id,timezone,currency,opening_hours) on public.gym_settings to studio_local_onboarding_writer;
grant select(id),insert(id,full_name) on public.profiles to studio_local_onboarding_writer;
grant select(id,gym_id,user_id,status),update(user_id) on public.members to studio_local_onboarding_writer;

create policy local_onboarding_switch_read on studio_private.local_onboarding_switch for select to studio_local_onboarding_writer using(true);
create policy owner_provision_self_read on studio_private.owner_provisions for select to studio_local_onboarding_writer
  using(actor_id=(select id from studio_private.platform_identity()));
create policy owner_provision_self_insert on studio_private.owner_provisions for insert to studio_local_onboarding_writer
  with check(actor_id=(select id from studio_private.platform_identity()));
create policy tenant_invite_local_read on studio_private.tenant_invitations for select to studio_local_onboarding_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin') or email=(select email from studio_private.platform_identity()));
create policy tenant_invite_local_insert on studio_private.tenant_invitations for insert to studio_local_onboarding_writer
  with check(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy tenant_invite_local_update on studio_private.tenant_invitations for update to studio_local_onboarding_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin') or email=(select email from studio_private.platform_identity()))
  with check(studio_private.has_active_gym_access(gym_id,'gym_admin') or accepted_by=(select id from studio_private.platform_identity()));
create policy onboarding_audit_local_append on studio_private.onboarding_audit for insert to studio_local_onboarding_writer
  with check(actor_id=(select id from studio_private.platform_identity()));
create policy onboarding_gym_active_read on public.gyms for select to studio_local_onboarding_writer using(status='active');
create policy onboarding_gym_insert on public.gyms for insert to studio_local_onboarding_writer
  with check(status='active' and (select id from studio_private.platform_identity()) is not null);
create policy onboarding_membership_self_read on public.gym_members for select to studio_local_onboarding_writer
  using(user_id=(select id from studio_private.platform_identity()));
create policy onboarding_membership_self_insert on public.gym_members for insert to studio_local_onboarding_writer
  with check(user_id=(select id from studio_private.platform_identity()) and status='active' and (
    (role='gym_admin' and exists(select 1 from studio_private.owner_provisions p where p.gym_id=gym_members.gym_id and p.actor_id=gym_members.user_id))
    or exists(select 1 from studio_private.tenant_invitations i where i.gym_id=gym_members.gym_id and i.role=gym_members.role
      and i.email=(select email from studio_private.platform_identity()) and i.accepted_at is null and i.revoked_at is null and i.expires_at>clock_timestamp())
  ));
create policy onboarding_gym_settings_insert on public.gym_settings for insert to studio_local_onboarding_writer
  with check(exists(select 1 from studio_private.owner_provisions p where p.gym_id=gym_settings.gym_id
    and p.actor_id=(select id from studio_private.platform_identity())));
create policy onboarding_profile_read on public.profiles for select to studio_local_onboarding_writer
  using(id=(select id from studio_private.platform_identity()));
create policy onboarding_profile_insert on public.profiles for insert to studio_local_onboarding_writer
  with check(id=(select id from studio_private.platform_identity()));
create policy onboarding_member_lookup on public.members for select to studio_local_onboarding_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin') or user_id=(select id from studio_private.platform_identity())
    or exists(select 1 from studio_private.tenant_invitations i where i.gym_id=members.gym_id and i.member_id=members.id
      and i.email=(select email from studio_private.platform_identity()) and i.accepted_at is null and i.revoked_at is null));
create policy onboarding_member_link on public.members for update to studio_local_onboarding_writer
  using(status='active' and user_id is null and exists(select 1 from studio_private.tenant_invitations i
    where i.gym_id=members.gym_id and i.member_id=members.id and i.role='member'
      and i.email=(select email from studio_private.platform_identity()) and i.accepted_at is null and i.revoked_at is null and i.expires_at>clock_timestamp()))
  with check(status='active' and user_id=(select id from studio_private.platform_identity()));

set role studio_local_onboarding_writer;
create function studio_private.local_onboarding_enabled() returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce((select enabled from studio_private.local_onboarding_switch),false)
$$;
revoke all on function studio_private.local_onboarding_enabled() from public,anon,authenticated,service_role;

create function studio_private.provision_verified_owner(p_owner text,p_name text,p_slug text,p_timezone text,p_currency text,p_confirm boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare actor uuid; gym uuid;
begin
  if not studio_private.local_onboarding_enabled() then return '{"kind":"disabled"}'; end if;
  select id into actor from studio_private.platform_identity();
  if actor is null then raise insufficient_privilege; end if;
  perform studio_private.platform_lock();
  select gym_id into gym from studio_private.owner_provisions where actor_id=actor;
  if found then return jsonb_build_object('kind','ready','gym',gym); end if;
  if not studio_private.consume_operation_budget('invitation_accept') then return '{"kind":"limited"}'; end if;
  if p_confirm is distinct from true or p_owner is null or length(btrim(p_owner)) not between 1 and 200 or p_owner ~ '[[:cntrl:]]'
    or p_name is null or length(btrim(p_name)) not between 1 and 200 or p_name ~ '[[:cntrl:]]'
    or p_slug is null or length(p_slug)>80 or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or studio_private.is_gym_timezone(p_timezone) is not true or p_currency is null or p_currency !~ '^[A-Z]{3}$'
    then return '{"kind":"invalid"}'; end if;
  if exists(select from public.gym_members where user_id=actor) then return '{"kind":"conflict"}'; end if;
  gym:=gen_random_uuid();
  insert into public.gyms(id,name,slug,status) values(gym,btrim(p_name),p_slug,'active');
  insert into studio_private.owner_provisions(actor_id,gym_id) values(actor,gym);
  insert into public.profiles(id,full_name) values(actor,btrim(p_owner)) on conflict(id) do nothing;
  insert into public.gym_members(gym_id,user_id,role,status) values(gym,actor,'gym_admin','active');
  insert into public.gym_settings(gym_id,timezone,currency,opening_hours) values(gym,p_timezone,p_currency,'[null,null,null,null,null,null,null]');
  insert into studio_private.onboarding_audit(gym_id,actor_id,target_id,action) values(gym,actor,gym,'owner_provisioned');
  return jsonb_build_object('kind','ready','gym',gym);
exception when unique_violation then return '{"kind":"conflict"}';
  when check_violation then return '{"kind":"invalid"}';
end $$;

create function studio_private.list_tenant_invitations(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.local_onboarding_enabled() then return '{"kind":"disabled"}'; end if;
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return jsonb_build_object('kind','ready','rows',(select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at desc,i.id),'[]')
    from (select id,email,role,member_id,expires_at,accepted_at,revoked_at,created_at,
      case when accepted_at is not null then 'accepted' when revoked_at is not null then 'revoked'
        when expires_at<=statement_timestamp() then 'expired' else 'pending' end as disposition
      from studio_private.tenant_invitations where gym_id=p_gym order by created_at desc,id limit 50) i));
end $$;

create function studio_private.manage_tenant_invitation(p_gym uuid,p_id uuid,p_previous uuid,p_email text,p_role text,p_member uuid,p_digest text,p_action text)
returns text language plpgsql volatile security definer set search_path='' as $$
declare actor uuid; prior studio_private.tenant_invitations%rowtype; email_address text;
begin
  if not studio_private.local_onboarding_enabled() then return 'disabled'; end if;
  select id into actor from studio_private.platform_identity();
  if actor is null or not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  perform studio_private.platform_lock();
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('invitation_accept') then return 'limited'; end if;
  if p_action is null or p_action not in ('issue','resend','revoke') then return 'invalid'; end if;
  if p_action<>'revoke' and exists(select 1 from studio_private.tenant_invitations where id=p_id and gym_id=p_gym) then return 'unchanged'; end if;
  if p_action<>'issue' then
    select * into prior from studio_private.tenant_invitations where id=p_previous and gym_id=p_gym;
    if not found or prior.accepted_at is not null then return 'conflict'; end if;
    if prior.revoked_at is not null then return case when p_action='revoke' then 'unchanged' else 'conflict' end; end if;
    if p_action='revoke' then
      update studio_private.tenant_invitations set revoked_at=clock_timestamp() where id=prior.id;
      insert into studio_private.onboarding_audit(gym_id,actor_id,target_id,action) values(p_gym,actor,prior.id,'tenant_invitation_revoked');
      return 'revoked';
    end if;
    p_email:=prior.email; p_role:=prior.role; p_member:=prior.member_id;
  end if;
  email_address:=lower(btrim(p_email));
  if p_id is null or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' or email_address is null or length(email_address)>254
    or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or p_role is null or p_role not in ('trainer','member')
    or (p_role='trainer' and p_member is not null) then return 'invalid'; end if;
  if p_member is not null and not exists(select 1 from public.members
    where gym_id=p_gym and id=p_member and status='active' and user_id is null) then return 'conflict'; end if;
  if p_action='resend' then update studio_private.tenant_invitations set revoked_at=clock_timestamp() where id=prior.id; end if;
  insert into studio_private.tenant_invitations(id,gym_id,email,role,member_id,token_digest)
    values(p_id,p_gym,email_address,p_role,p_member,p_digest);
  insert into studio_private.onboarding_audit(gym_id,actor_id,target_id,action)
    values(p_gym,actor,p_id,case when p_action='resend' then 'tenant_invitation_resent' else 'tenant_invitation_issued' end);
  return 'issued';
exception when unique_violation then return 'conflict';
end $$;

create function studio_private.accept_tenant_invitation(p_token text,p_name text)
returns text language plpgsql volatile security definer set search_path='' as $$
declare identity record; invite studio_private.tenant_invitations%rowtype;
begin
  if not studio_private.local_onboarding_enabled() then return 'disabled'; end if;
  select * into identity from studio_private.platform_identity();
  if identity.id is null then raise insufficient_privilege; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_name is null or length(btrim(p_name)) not between 1 and 200
    or p_name ~ '[[:cntrl:]]' then return 'invalid'; end if;
  perform studio_private.platform_lock();
  if not studio_private.consume_operation_budget('invitation_accept') then return 'limited'; end if;
  select * into invite from studio_private.tenant_invitations
    where token_digest=encode(sha256(convert_to(p_token,'UTF8')),'hex') and email=identity.email;
  if not found or invite.revoked_at is not null then return 'unavailable'; end if;
  if invite.accepted_at is not null then return case when invite.accepted_by=identity.id then 'already_accepted' else 'unavailable' end; end if;
  if invite.expires_at<=clock_timestamp() then return 'expired'; end if;
  if not exists(select 1 from public.gyms where id=invite.gym_id and status='active')
    or exists(select 1 from public.gym_members where gym_id=invite.gym_id and user_id=identity.id) then return 'conflict'; end if;
  insert into public.profiles(id,full_name) values(identity.id,btrim(p_name)) on conflict(id) do nothing;
  insert into public.gym_members(gym_id,user_id,role,status) values(invite.gym_id,identity.id,invite.role,'active');
  if invite.member_id is not null then
    update public.members set user_id=identity.id where gym_id=invite.gym_id and id=invite.member_id and user_id is null and status='active';
    if not found then raise sqlstate 'PT409'; end if;
  end if;
  update studio_private.tenant_invitations set accepted_at=clock_timestamp(),accepted_by=identity.id where id=invite.id;
  insert into studio_private.onboarding_audit(gym_id,actor_id,target_id,action)
    values(invite.gym_id,identity.id,invite.id,'tenant_invitation_accepted');
  return 'accepted';
exception when unique_violation or sqlstate 'PT409' then return 'conflict';
end $$;

reset role;
revoke create on schema studio_private from studio_local_onboarding_writer;
revoke studio_local_onboarding_writer from current_user;

create function public.provision_verified_owner(p_owner text,p_name text,p_slug text,p_timezone text,p_currency text,p_confirm boolean)
returns jsonb language sql volatile security invoker set search_path='' as $$ select studio_private.provision_verified_owner($1,$2,$3,$4,$5,$6) $$;
create function public.list_tenant_invitations(p_gym uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.list_tenant_invitations($1) $$;
create function public.manage_tenant_invitation(p_gym uuid,p_id uuid,p_previous uuid,p_email text,p_role text,p_member uuid,p_digest text,p_action text)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.manage_tenant_invitation($1,$2,$3,$4,$5,$6,$7,$8) $$;
create function public.accept_tenant_invitation(p_token text,p_name text)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.accept_tenant_invitation($1,$2) $$;

revoke all on function public.provision_verified_owner(text,text,text,text,text,boolean),studio_private.provision_verified_owner(text,text,text,text,text,boolean),
 public.list_tenant_invitations(uuid),studio_private.list_tenant_invitations(uuid),
 public.manage_tenant_invitation(uuid,uuid,uuid,text,text,uuid,text,text),studio_private.manage_tenant_invitation(uuid,uuid,uuid,text,text,uuid,text,text),
 public.accept_tenant_invitation(text,text),studio_private.accept_tenant_invitation(text,text) from public,anon,authenticated,service_role;
grant execute on function public.provision_verified_owner(text,text,text,text,text,boolean),studio_private.provision_verified_owner(text,text,text,text,text,boolean),
 public.list_tenant_invitations(uuid),studio_private.list_tenant_invitations(uuid),
 public.manage_tenant_invitation(uuid,uuid,uuid,text,text,uuid,text,text),studio_private.manage_tenant_invitation(uuid,uuid,uuid,text,text,uuid,text,text),
 public.accept_tenant_invitation(text,text),studio_private.accept_tenant_invitation(text,text) to authenticated;
