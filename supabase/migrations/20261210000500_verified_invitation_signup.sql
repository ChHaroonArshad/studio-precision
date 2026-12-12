-- One short-lived browser challenge per invitation. Store only its digest.
create table studio_private.tenant_invitation_signup (
  invitation_id uuid primary key references studio_private.tenant_invitations(id) on delete restrict,
  challenge_digest text not null unique check(challenge_digest ~ '^[0-9a-f]{64}$'),
  display_name text not null check(length(btrim(display_name)) between 1 and 150 and display_name !~ '[[:cntrl:]]'),
  expires_at timestamptz not null
);
alter table studio_private.tenant_invitation_signup enable row level security;
revoke all on studio_private.tenant_invitation_signup from public,anon,authenticated,service_role;

create role studio_invitation_signup_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_invitation_signup_writer,studio_local_onboarding_writer to current_user with inherit false,set true;
grant usage on schema studio_private,public to studio_invitation_signup_writer;
grant create on schema public to studio_invitation_signup_writer;
grant create on schema studio_private to studio_local_onboarding_writer;
grant select(enabled) on studio_private.local_onboarding_switch to studio_invitation_signup_writer;
grant select(id,email,token_digest,gym_id,expires_at,accepted_at,revoked_at)
  on studio_private.tenant_invitations to studio_invitation_signup_writer;
grant select(id,status) on public.gyms to studio_invitation_signup_writer;
grant select(invitation_id),insert(invitation_id,challenge_digest,display_name,expires_at),
  update(challenge_digest,display_name,expires_at) on studio_private.tenant_invitation_signup to studio_invitation_signup_writer;
grant select(invitation_id,challenge_digest,display_name,expires_at)
  on studio_private.tenant_invitation_signup to studio_local_onboarding_writer;

create policy invite_signup_switch_read on studio_private.local_onboarding_switch for select to studio_invitation_signup_writer using(true);
create policy invite_signup_active_gym on public.gyms for select to studio_invitation_signup_writer using(status='active');
create policy invite_signup_pending_read on studio_private.tenant_invitations for select to studio_invitation_signup_writer
  using(accepted_at is null and revoked_at is null and expires_at>statement_timestamp());
create policy invite_signup_writer_read on studio_private.tenant_invitation_signup for select to studio_invitation_signup_writer using(true);
create policy invite_signup_insert on studio_private.tenant_invitation_signup for insert to studio_invitation_signup_writer
  with check(exists(select from studio_private.tenant_invitations i where i.id=invitation_id));
create policy invite_signup_update on studio_private.tenant_invitation_signup for update to studio_invitation_signup_writer
  using(exists(select from studio_private.tenant_invitations i where i.id=invitation_id))
  with check(exists(select from studio_private.tenant_invitations i where i.id=invitation_id));
create policy invite_signup_recipient_read on studio_private.tenant_invitation_signup for select to studio_local_onboarding_writer
  using(exists(select from studio_private.tenant_invitations i where i.id=invitation_id and i.email=(select email from studio_private.platform_identity())));

set role studio_invitation_signup_writer;
-- The public RPC intentionally accepts a capability proof from a signed-out browser.
-- Its restricted owner can create a challenge but cannot read Auth identities or grant membership.
create function public.prepare_tenant_invitation_signup(p_token text,p_email text,p_name text,p_challenge text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare invite record;
begin
  if not coalesce((select enabled from studio_private.local_onboarding_switch),false)
    or p_token is null or p_token !~ '^[0-9a-f]{64}$'
    or p_challenge is null or p_challenge !~ '^[0-9a-f]{64}$'
    or p_email is null or length(p_email)>254 or lower(btrim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+[.]test$'
    or p_name is null or length(btrim(p_name)) not between 1 and 150 or p_name ~ '[[:cntrl:]]' then return false; end if;
  select i.id,i.expires_at into invite from studio_private.tenant_invitations i
    join public.gyms g on g.id=i.gym_id and g.status='active'
    where i.token_digest=encode(sha256(convert_to(p_token,'UTF8')),'hex') and i.email=lower(btrim(p_email));
  if not found then return false; end if;
  insert into studio_private.tenant_invitation_signup(invitation_id,challenge_digest,display_name,expires_at)
    values(invite.id,p_challenge,btrim(p_name),least(invite.expires_at,clock_timestamp()+interval '30 minutes'))
    on conflict(invitation_id) do update set challenge_digest=p_challenge,
      display_name=btrim(p_name),expires_at=least(invite.expires_at,clock_timestamp()+interval '30 minutes');
  return true;
exception when unique_violation then return false;
end $$;
revoke all on function public.prepare_tenant_invitation_signup(text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.prepare_tenant_invitation_signup(text,text,text,text) to anon;
reset role;
revoke create on schema public from studio_invitation_signup_writer;
revoke studio_invitation_signup_writer from current_user;

set role studio_local_onboarding_writer;
-- Both acceptance paths run the same transaction. This digest entry point is owner-only.
create function studio_private.accept_tenant_invitation_digest(p_digest text,p_name text)
returns text language plpgsql volatile security invoker set search_path='' as $$
declare identity record; invite studio_private.tenant_invitations%rowtype;
begin
  if not studio_private.local_onboarding_enabled() then return 'disabled'; end if;
  select * into identity from studio_private.platform_identity();
  if identity.id is null then raise insufficient_privilege; end if;
  if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' or p_name is null or length(btrim(p_name)) not between 1 and 200
    or p_name ~ '[[:cntrl:]]' then return 'invalid'; end if;
  perform studio_private.platform_lock();
  if not studio_private.consume_operation_budget('invitation_accept') then return 'limited'; end if;
  select * into invite from studio_private.tenant_invitations where token_digest=p_digest and email=identity.email;
  if not found or invite.revoked_at is not null then return 'unavailable'; end if;
  if invite.accepted_at is not null then return case when invite.accepted_by=identity.id then 'already_accepted' else 'unavailable' end; end if;
  if invite.expires_at<=clock_timestamp() then return 'expired'; end if;
  if not exists(select from public.gyms where id=invite.gym_id and status='active')
    or exists(select from public.gym_members where gym_id=invite.gym_id and user_id=identity.id) then return 'conflict'; end if;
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
revoke all on function studio_private.accept_tenant_invitation_digest(text,text) from public,anon,authenticated,service_role;

create or replace function studio_private.accept_tenant_invitation(p_token text,p_name text)
returns text language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.local_onboarding_enabled() then return 'disabled'; end if;
  if (select id from studio_private.platform_identity()) is null then raise insufficient_privilege; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  return studio_private.accept_tenant_invitation_digest(encode(sha256(convert_to(p_token,'UTF8')),'hex'),p_name);
end $$;

create function studio_private.finish_tenant_invitation_signup(p_challenge text)
returns text language plpgsql volatile security definer set search_path='' as $$
declare context record;
begin
  if not studio_private.local_onboarding_enabled() then return 'disabled'; end if;
  if (select id from studio_private.platform_identity()) is null then raise insufficient_privilege; end if;
  if p_challenge is null or p_challenge !~ '^[0-9a-f]{64}$' then return 'unavailable'; end if;
  select i.token_digest,c.display_name into context from studio_private.tenant_invitation_signup c
    join studio_private.tenant_invitations i on i.id=c.invitation_id
    where c.challenge_digest=encode(sha256(convert_to(p_challenge,'UTF8')),'hex') and c.expires_at>clock_timestamp();
  if not found then return 'unavailable'; end if;
  return studio_private.accept_tenant_invitation_digest(context.token_digest,context.display_name);
end $$;
revoke all on function studio_private.finish_tenant_invitation_signup(text) from public,anon,authenticated,service_role;
grant execute on function studio_private.finish_tenant_invitation_signup(text) to authenticated;
reset role;
revoke create on schema studio_private from studio_local_onboarding_writer;
revoke studio_local_onboarding_writer from current_user;

create function public.finish_tenant_invitation_signup(p_challenge text)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.finish_tenant_invitation_signup($1) $$;
revoke all on function public.finish_tenant_invitation_signup(text) from public,anon,authenticated,service_role;
grant execute on function public.finish_tenant_invitation_signup(text) to authenticated;
