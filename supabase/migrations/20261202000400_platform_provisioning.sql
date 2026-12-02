-- This bridge reads only the identity presented by the verified API request.
-- The migration executor needs these managed Auth column privileges itself.
do $$
begin
  if not has_schema_privilege(current_user,'auth','USAGE')
    or not has_function_privilege(current_user,'auth.uid()','EXECUTE')
    or exists (select from (values
      ('auth.users','id'),('auth.users','email'),('auth.users','is_anonymous'),
      ('auth.users','email_confirmed_at'),('auth.users','deleted_at'),('auth.users','banned_until'),
      ('auth.mfa_factors','user_id'),('auth.mfa_factors','status'),('auth.mfa_factors','factor_type')
    ) as required_access(relation_name,column_name)
    where not has_column_privilege(current_user,relation_name,column_name,'SELECT'))
  then raise exception using errcode = '42501', message = 'Platform migration executor lacks the required Auth read privileges'; end if;
end
$$;

create function studio_private.platform_identity()
returns table (id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, pg_catalog.lower(pg_catalog.btrim(u.email))
  from auth.users u
  cross join (select nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb as jwt) c
  where u.id = (select auth.uid()) and u.id::text = c.jwt->>'sub'
    and c.jwt->>'role' = 'authenticated'
    and not coalesce(c.jwt->'amr' @> '[{"method":"recovery"}]'::jsonb, false)
    and not coalesce(c.jwt->'amr' @> '["recovery"]'::jsonb, false)
    and c.jwt->>'is_anonymous' is distinct from 'true'
    and not u.is_anonymous and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= pg_catalog.statement_timestamp())
$$;

create function studio_private.platform_verified_totp() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.mfa_factors f
    where f.user_id = (select id from studio_private.platform_identity())
      and f.status = 'verified' and f.factor_type = 'totp'
  )
$$;

create table studio_private.platform_operators (
  user_id uuid primary key references auth.users(id) on delete restrict,
  permissions text[] not null check (
    pg_catalog.cardinality(permissions) between 1 and 4
    and pg_catalog.array_position(permissions, null) is null
    and permissions <@ array['overview','provision','gym_status','audit']::text[]
    and permissions @> array['overview']::text[]
  ),
  revoked_at timestamptz
);

create table studio_private.platform_config (
  singleton boolean primary key default true check (singleton),
  invitation_hours integer not null default 48 check (invitation_hours between 1 and 168)
);
insert into studio_private.platform_config default values;

create table studio_private.platform_provisions (
  gym_id uuid primary key references public.gyms(id) on delete restrict,
  request_id uuid not null unique,
  requested_by uuid not null references auth.users(id) on delete restrict,
  initial_state text not null check (initial_state in ('active','suspended')),
  request_data jsonb not null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  completed_at timestamptz
);

create table studio_private.platform_invitations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null references studio_private.platform_provisions(gym_id) on delete restrict,
  request_id uuid not null unique,
  email text not null check (pg_catalog.char_length(email) <= 254),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete restrict,
  check ((accepted_at is null) = (accepted_by is null)),
  check (accepted_at is null or cancelled_at is null)
);
create unique index platform_invitations_one_pending on studio_private.platform_invitations(gym_id)
  where accepted_at is null and cancelled_at is null;

create table studio_private.platform_audit (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  actor_id uuid,
  executor text,
  gym_id uuid,
  target_id uuid,
  action text not null check (action in (
    'gym_provisioned','invitation_issued','invitation_cancelled','invitation_accepted',
    'gym_suspended','gym_restored','operator_bootstrapped','operator_revoked','operator_recovered','operation_denied'
  )),
  reason_code text,
  occurred_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (actor_id is not null or executor is not null)
);
create index platform_audit_recent on studio_private.platform_audit(occurred_at desc,id desc);

alter table studio_private.platform_operators enable row level security;
alter table studio_private.platform_config enable row level security;
alter table studio_private.platform_provisions enable row level security;
alter table studio_private.platform_invitations enable row level security;
alter table studio_private.platform_audit enable row level security;
revoke all on studio_private.platform_operators, studio_private.platform_config, studio_private.platform_provisions,
  studio_private.platform_invitations, studio_private.platform_audit from public, anon, authenticated, service_role;

create role studio_platform_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_platform_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_platform_reader, studio_platform_writer to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_platform_reader, studio_platform_writer;
revoke all on function studio_private.platform_identity(), studio_private.platform_verified_totp()
  from public, anon, authenticated, service_role;
grant execute on function studio_private.platform_identity() to studio_platform_reader, studio_platform_writer;
grant execute on function studio_private.platform_verified_totp() to studio_platform_reader, studio_platform_writer;

grant select (user_id,permissions,revoked_at) on studio_private.platform_operators to studio_platform_reader, studio_platform_writer;
grant select (invitation_hours) on studio_private.platform_config to studio_platform_writer;
grant select (gym_id,initial_state,completed_at,created_at) on studio_private.platform_provisions to studio_platform_reader;
grant select (gym_id,request_id,requested_by,initial_state,request_data,completed_at),
  insert (gym_id,request_id,requested_by,initial_state,request_data), update (completed_at)
  on studio_private.platform_provisions to studio_platform_writer;
grant select (id,gym_id,email,expires_at,accepted_at,cancelled_at) on studio_private.platform_invitations to studio_platform_reader;
grant select (id,gym_id,request_id,email,expires_at,accepted_at,accepted_by,cancelled_at),
  insert (gym_id,request_id,email,expires_at), update (accepted_at,accepted_by,cancelled_at)
  on studio_private.platform_invitations to studio_platform_writer;
grant select (id,actor_id,gym_id,target_id,action,reason_code,occurred_at) on studio_private.platform_audit to studio_platform_reader;
grant insert (actor_id,gym_id,target_id,action,reason_code) on studio_private.platform_audit to studio_platform_writer;

grant select (id,name,slug,status,updated_at) on public.gyms to studio_platform_reader, studio_platform_writer;
grant insert (name,slug,status), update (status) on public.gyms to studio_platform_writer;
grant select (gym_id,status) on public.gym_members to studio_platform_reader, studio_platform_writer;
grant insert (gym_id,user_id,role,status) on public.gym_members to studio_platform_writer;
grant select (id), insert (id,full_name) on public.profiles to studio_platform_writer;
grant insert (gym_id,timezone,currency,opening_hours) on public.gym_settings to studio_platform_writer;
grant execute on function studio_private.is_gym_timezone(text), studio_private.valid_gym_opening_hours(jsonb) to studio_platform_writer;

-- Only the fixed entry points can assume these NOLOGIN roles.
create policy platform_staff_self on studio_private.platform_operators for select to studio_platform_reader, studio_platform_writer
  using (user_id = (select id from studio_private.platform_identity()));
create policy platform_config_writer_read on studio_private.platform_config for select to studio_platform_writer using (true);
create policy platform_provisions_read on studio_private.platform_provisions for select to studio_platform_reader, studio_platform_writer using (true);
create policy platform_provisions_create on studio_private.platform_provisions for insert to studio_platform_writer with check (requested_by = (select id from studio_private.platform_identity()));
create policy platform_provisions_finish on studio_private.platform_provisions for update to studio_platform_writer using (completed_at is null) with check (completed_at is not null);
create policy platform_invites_read on studio_private.platform_invitations for select to studio_platform_reader, studio_platform_writer using (true);
create policy platform_invites_create on studio_private.platform_invitations for insert to studio_platform_writer with check (true);
create policy platform_invites_change on studio_private.platform_invitations for update to studio_platform_writer
  using (accepted_at is null and cancelled_at is null) with check (accepted_at is not null or cancelled_at is not null);
create policy platform_audit_read on studio_private.platform_audit for select to studio_platform_reader using (true);
create policy platform_audit_append on studio_private.platform_audit for insert to studio_platform_writer with check (actor_id = (select id from studio_private.platform_identity()));
create policy platform_gyms_read on public.gyms for select to studio_platform_reader, studio_platform_writer using (true);
create policy platform_gyms_create on public.gyms for insert to studio_platform_writer with check (status = 'suspended');
create policy platform_gyms_state on public.gyms for update to studio_platform_writer using (true) with check (status in ('active','suspended'));
create policy platform_members_count on public.gym_members for select to studio_platform_reader, studio_platform_writer using (true);
create policy platform_first_admin on public.gym_members for insert to studio_platform_writer
  with check (role = 'gym_admin' and status = 'active' and user_id = (select id from studio_private.platform_identity()));
create policy platform_profile_create on public.profiles for insert to studio_platform_writer with check (id = (select id from studio_private.platform_identity()));
create policy platform_profile_conflict on public.profiles for select to studio_platform_writer using (id = (select id from studio_private.platform_identity()));
create policy platform_settings_create on public.gym_settings for insert to studio_platform_writer
  with check (exists (select 1 from studio_private.platform_provisions p where p.gym_id = gym_settings.gym_id and p.completed_at is null));

create function studio_private.platform_actor(p_permission text) returns uuid
language sql stable security invoker set search_path = '' as $$
  select p.user_id
  from studio_private.platform_operators p
  where p.user_id = (select id from studio_private.platform_identity())
    and p.revoked_at is null and p.permissions @> array[p_permission]
    and nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb->>'aal' = 'aal2'
    and (select studio_private.platform_verified_totp())
$$;

create function studio_private.platform_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select case when studio_private.platform_actor('overview') is null
      then jsonb_build_object('kind','step_up')
      else jsonb_build_object('kind','ready','permissions',p.permissions) end
     from studio_private.platform_operators p where p.revoked_at is null),
    '{"kind":"denied"}'::jsonb
  )
$$;

create function studio_private.platform_dashboard(p_search text, p_page int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  can_provision boolean;
  can_audit boolean;
  search text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search,'')));
begin
  if studio_private.platform_actor('overview') is null then raise insufficient_privilege; end if;
  if pg_catalog.char_length(search) > 80 or p_page is null or p_page not between 1 and 101
    then raise exception using errcode = '22023', message = 'Invalid directory filter'; end if;
  can_provision := studio_private.platform_actor('provision') is not null;
  can_audit := studio_private.platform_actor('audit') is not null;
  return (
    with directory as (
      select g.id,g.name,g.slug,g.status,g.updated_at,
        case when p.gym_id is null then 'established'
          when p.completed_at is not null then 'complete' else 'awaiting_admin' end as onboarding,
        (select count(*) from public.gym_members m where m.gym_id = g.id and m.status = 'active') as memberships,
        case when can_provision then (
          select jsonb_build_object('id',i.id,'email',i.email,'expires_at',i.expires_at,
            'state',case when i.expires_at <= pg_catalog.statement_timestamp() then 'expired' else 'pending' end)
          from studio_private.platform_invitations i where i.gym_id = g.id and i.cancelled_at is null and i.accepted_at is null
        ) end as invitation
      from public.gyms g left join studio_private.platform_provisions p on p.gym_id = g.id
      where search = '' or pg_catalog.strpos(pg_catalog.lower(g.name),search) > 0 or pg_catalog.strpos(g.slug,search) > 0
      order by g.name,g.id limit 13 offset ((p_page-1)*12)
    ), stats as (
      select count(*) as total,
        count(*) filter(where g.status = 'active') as active,
        count(*) filter(where g.status = 'suspended' and (p.gym_id is null or p.completed_at is not null)) as suspended,
        count(*) filter(where p.gym_id is not null and p.completed_at is null) as onboarding
      from public.gyms g left join studio_private.platform_provisions p on p.gym_id = g.id
    )
    select jsonb_build_object('gyms',(select coalesce(jsonb_agg(to_jsonb(d) order by d.name,d.id),'[]') from directory d),
      'stats', (select to_jsonb(s) from stats s) || jsonb_build_object(
        'memberships',(select count(*) from public.gym_members where status = 'active'),
        'pending',(select count(*) from studio_private.platform_invitations where accepted_at is null and cancelled_at is null
          and expires_at > pg_catalog.statement_timestamp())
      ), 'activity',case when can_audit then (
        select coalesce(jsonb_agg(to_jsonb(a) order by a.occurred_at desc,a.id desc),'[]')
        from (select id,actor_id,gym_id,target_id,action,reason_code,occurred_at from studio_private.platform_audit
          order by occurred_at desc,id desc limit 20) a
      ) else '[]'::jsonb end)
  );
end
$$;

-- Platform writes and the trusted staff lifecycle share a small, transaction-scoped mutex.
-- Verify the current grant after taking it. Higher isolation levels are rejected to avoid stale grants.
create function studio_private.platform_lock() returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception using errcode = '25001', message = 'Platform changes require read committed isolation';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(8273012910011726);
end
$$;

create function studio_private.platform_email(p_email text) returns text
language sql immutable security invoker set search_path = '' as $$
  select case when pg_catalog.char_length(v.email) between 3 and 254
    and v.email ~ '^[a-z0-9_+%.-]+@[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$'
    and v.email !~ '(^\.|\.\.|\.@|@[^@]{254})'
    then v.email end
  from (select pg_catalog.lower(pg_catalog.btrim(p_email)) as email) v
$$;

create function studio_private.platform_issue(p_gym uuid,p_request uuid,p_email text,p_actor uuid) returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare
  invitation_id uuid;
begin
  insert into studio_private.platform_invitations(gym_id,request_id,email,expires_at)
    values(p_gym,p_request,p_email,pg_catalog.clock_timestamp() +
      pg_catalog.make_interval(hours => (select invitation_hours from studio_private.platform_config)))
    returning id into invitation_id;
  insert into studio_private.platform_audit(actor_id,gym_id,target_id,action)
    values(p_actor,p_gym,invitation_id,'invitation_issued');
  return invitation_id;
end
$$;

create function studio_private.platform_provision(p_request uuid,p_name text,p_slug text,p_timezone text,p_currency text,
  p_email text,p_initial_state text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  gym uuid;
  previous record;
  recipient_email text := studio_private.platform_email(p_email);
  clean_name text := pg_catalog.btrim(p_name);
  payload jsonb;
begin
  perform studio_private.platform_lock();
  actor := studio_private.platform_actor('provision');
  if actor is null then raise insufficient_privilege; end if;
  if p_request is null or clean_name is null or pg_catalog.char_length(clean_name) not between 1 and 200
    or clean_name ~ '[[:cntrl:]]'
    or p_slug is null or pg_catalog.char_length(p_slug) > 80 or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_timezone is null or pg_catalog.char_length(p_timezone) > 100 or p_currency is null or p_currency !~ '^[A-Z]{3}$'
    or recipient_email is null or p_initial_state is null or p_initial_state not in ('active','suspended') then return 'invalid'; end if;
  payload := jsonb_build_array(clean_name,p_slug,p_timezone,p_currency,p_initial_state);
  select requested_by,request_data into previous from studio_private.platform_provisions where request_id = p_request;
  if found then
    return case when previous.requested_by = actor and previous.request_data = payload
      and exists (select from studio_private.platform_invitations i where i.request_id = p_request and i.email = recipient_email)
      then 'unchanged' else 'conflict' end;
  end if;
  if exists(select 1 from studio_private.platform_invitations where request_id = p_request)
    or exists(select 1 from public.gyms where slug = p_slug) then return 'conflict'; end if;
  insert into public.gyms(name,slug,status) values(clean_name,p_slug,'suspended') returning id into gym;
  insert into studio_private.platform_provisions(gym_id,request_id,requested_by,initial_state,request_data)
    values(gym,p_request,actor,p_initial_state,payload);
  insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
    values(gym,p_timezone,p_currency,'[null,null,null,null,null,null,null]'::jsonb);
  insert into studio_private.platform_audit(actor_id,gym_id,action) values(actor,gym,'gym_provisioned');
  perform studio_private.platform_issue(gym,p_request,recipient_email,actor);
  return 'created';
exception when check_violation then return 'invalid';
          when unique_violation then return 'conflict';
end
$$;

create function studio_private.platform_manage_invitation(p_gym uuid,p_request uuid,p_expected uuid,p_email text,p_action text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  existing record;
  previous record;
  recipient_email text := studio_private.platform_email(p_email);
begin
  perform studio_private.platform_lock();
  actor := studio_private.platform_actor('provision');
  if actor is null then raise insufficient_privilege; end if;
  if p_gym is null or p_action is null or p_action not in ('cancel','issue')
    or (p_action = 'issue' and (recipient_email is null or p_request is null)) then return 'invalid'; end if;
  if not exists(select 1 from studio_private.platform_provisions where gym_id = p_gym and completed_at is null)
    then return 'conflict'; end if;
  if p_action = 'issue' then
    select i.gym_id,i.email into previous from studio_private.platform_invitations i where i.request_id = p_request;
    if found then return case when previous.gym_id = p_gym and previous.email = recipient_email then 'unchanged' else 'conflict' end; end if;
  end if;
  select id,cancelled_at,expires_at into existing from studio_private.platform_invitations
    where gym_id = p_gym and accepted_at is null and cancelled_at is null;
  if existing.id is distinct from p_expected then
    if p_action = 'cancel' and existing.id is null and exists(select 1 from studio_private.platform_invitations
      where id = p_expected and gym_id = p_gym and cancelled_at is not null) then return 'unchanged'; end if;
    return 'conflict';
  end if;
  if p_action = 'cancel' and existing.id is null then return 'conflict'; end if;
  if p_action = 'issue' and existing.id is not null and existing.expires_at > pg_catalog.clock_timestamp() then return 'conflict'; end if;
  if existing.id is not null then
    update studio_private.platform_invitations set cancelled_at = pg_catalog.clock_timestamp() where id = existing.id;
    insert into studio_private.platform_audit(actor_id,gym_id,target_id,action,reason_code)
      values(actor,p_gym,existing.id,'invitation_cancelled',case when p_action = 'issue' then 'expired' else 'operator_request' end);
  end if;
  if p_action = 'cancel' then return 'cancelled'; end if;
  perform studio_private.platform_issue(p_gym,p_request,recipient_email,actor);
  return 'issued';
end
$$;

create function studio_private.platform_accept(p_invitation uuid,p_name text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  identity record;
  invitation record;
  target_state text;
  clean_name text := pg_catalog.btrim(p_name);
begin
  perform studio_private.platform_lock();
  select * into identity from studio_private.platform_identity();
  if identity.id is null then raise insufficient_privilege; end if;
  select id,gym_id,email,expires_at,cancelled_at,accepted_by into invitation
    from studio_private.platform_invitations where id = p_invitation;
  if invitation.id is null or invitation.email is distinct from identity.email then return 'unavailable'; end if;
  if invitation.accepted_by is not null then
    return case when invitation.accepted_by = identity.id then 'already_accepted' else 'unavailable' end;
  end if;
  if invitation.cancelled_at is not null then return 'unavailable'; end if;
  if invitation.expires_at <= pg_catalog.clock_timestamp() then return 'expired'; end if;
  if clean_name is null or pg_catalog.char_length(clean_name) not between 1 and 200 or clean_name ~ '[[:cntrl:]]'
    then return 'invalid'; end if;
  select initial_state into target_state from studio_private.platform_provisions
    where gym_id = invitation.gym_id and completed_at is null;
  if not found or not exists(select 1 from public.gyms where id = invitation.gym_id and status = 'suspended')
    or exists(select 1 from public.gym_members where gym_id = invitation.gym_id) then return 'conflict'; end if;
  insert into public.profiles(id,full_name) values(identity.id,clean_name) on conflict (id) do nothing;
  insert into public.gym_members(gym_id,user_id,role,status) values(invitation.gym_id,identity.id,'gym_admin','active');
  update studio_private.platform_invitations set accepted_at = pg_catalog.clock_timestamp(),accepted_by = identity.id where id = invitation.id;
  update studio_private.platform_provisions set completed_at = pg_catalog.clock_timestamp() where gym_id = invitation.gym_id;
  update public.gyms set status = target_state where id = invitation.gym_id;
  insert into studio_private.platform_audit(actor_id,gym_id,target_id,action)
    values(identity.id,invitation.gym_id,invitation.id,'invitation_accepted');
  return 'accepted';
exception when unique_violation then return 'conflict';
end
$$;

create function studio_private.platform_gym_status(p_gym uuid,p_expected timestamptz,p_state text,p_reason text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  affected integer;
begin
  perform studio_private.platform_lock();
  actor := studio_private.platform_actor('gym_status');
  if actor is null then raise insufficient_privilege; end if;
  if p_gym is null or p_expected is null or not pg_catalog.isfinite(p_expected) or p_state is null
    or p_state not in ('active','suspended') or p_reason is null
    or p_reason not in ('client_request','policy_review','access_restored') then return 'invalid'; end if;
  if exists(select 1 from studio_private.platform_provisions where gym_id = p_gym and completed_at is null)
    then return 'conflict'; end if;
  update public.gyms set status = p_state where id = p_gym and updated_at = p_expected and status <> p_state;
  get diagnostics affected = row_count;
  if affected <> 1 then
    insert into studio_private.platform_audit(actor_id,gym_id,action,reason_code) values(actor,p_gym,'operation_denied','stale_gym_state');
    return 'conflict';
  end if;
  insert into studio_private.platform_audit(actor_id,gym_id,action,reason_code)
    values(actor,p_gym,case when p_state = 'active' then 'gym_restored' else 'gym_suspended' end,p_reason);
  return 'updated';
end
$$;

-- Trusted operator only. The migration owner remains the only caller. Record the
-- incident/change ticket linking this SQL session to the named approver.
create function studio_private.platform_operator_maintenance(p_user uuid,p_action text,p_permissions text[],p_ticket text)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform studio_private.platform_lock();
  if p_action is null or p_action not in ('bootstrap','revoke','recover') or p_ticket is null or p_ticket !~ '^[A-Z0-9][A-Z0-9-]{2,47}$'
    then raise exception using errcode = '22023', message = 'Invalid operator maintenance request'; end if;
  if p_action = 'revoke' then
    update studio_private.platform_operators set revoked_at = pg_catalog.clock_timestamp() where user_id = p_user and revoked_at is null;
  else
    if not exists(select 1 from auth.users where id = p_user and not is_anonymous and email_confirmed_at is not null
      and deleted_at is null and (banned_until is null or banned_until <= pg_catalog.statement_timestamp()))
      then raise exception using errcode = '22023', message = 'Ineligible operator'; end if;
    if not exists(select 1 from auth.mfa_factors where user_id = p_user and status = 'verified' and factor_type = 'totp')
      then raise exception using errcode = '22023', message = 'A verified operator authenticator is required'; end if;
    if p_action = 'bootstrap' then
      insert into studio_private.platform_operators(user_id,permissions) values(p_user,p_permissions);
    else
      update studio_private.platform_operators set revoked_at = null,permissions = p_permissions where user_id = p_user and revoked_at is not null;
    end if;
  end if;
  if not found then raise exception using errcode = '22023', message = 'No eligible operator state transition'; end if;
  insert into studio_private.platform_audit(executor,target_id,action,reason_code)
    values(session_user,p_user,case p_action when 'bootstrap' then 'operator_bootstrapped'
      when 'revoke' then 'operator_revoked' else 'operator_recovered' end,p_ticket);
end
$$;

revoke all on function studio_private.platform_actor(text), studio_private.platform_lock(), studio_private.platform_email(text),
  studio_private.platform_issue(uuid,uuid,text,uuid), studio_private.platform_operator_maintenance(uuid,text,text[],text)
  from public,anon,authenticated,service_role;
grant execute on function studio_private.platform_actor(text) to studio_platform_reader,studio_platform_writer;
grant execute on function studio_private.platform_lock(), studio_private.platform_email(text), studio_private.platform_issue(uuid,uuid,text,uuid)
  to studio_platform_writer;

grant create on schema studio_private to studio_platform_reader,studio_platform_writer;
do $$
declare entry record;
begin
  for entry in (select * from (values
    ('platform_access()', 'studio_platform_reader'),
    ('platform_dashboard(text,int)', 'studio_platform_reader'),
    ('platform_provision(uuid,text,text,text,text,text,text)', 'studio_platform_writer'),
    ('platform_manage_invitation(uuid,uuid,uuid,text,text)', 'studio_platform_writer'),
    ('platform_accept(uuid,text)', 'studio_platform_writer'),
    ('platform_gym_status(uuid,timestamptz,text,text)', 'studio_platform_writer')
  ) as a(signature,owner_role)) loop
    execute 'revoke all on function studio_private.' || entry.signature || ' from public,anon,authenticated,service_role';
    execute 'grant execute on function studio_private.' || entry.signature || ' to authenticated';
    execute 'alter function studio_private.' || entry.signature || ' owner to ' || quote_ident(entry.owner_role);
  end loop;
end
$$;
revoke create on schema studio_private from studio_platform_reader,studio_platform_writer;
revoke studio_platform_reader,studio_platform_writer from current_user;

do $$
begin
  if exists (select from (values ('studio_platform_reader'),('studio_platform_writer')) r(role)
    where not has_schema_privilege(r.role,'studio_private','USAGE')
      or has_schema_privilege(r.role,'studio_private','CREATE')
      or has_schema_privilege(r.role,'public','CREATE')
      or pg_has_role('authenticated',r.role,'MEMBER'))
  then raise insufficient_privilege; end if;
end
$$;

create function public.platform_access() returns jsonb language sql stable security invoker set search_path = '' as $$
  select studio_private.platform_access()
$$;
create function public.platform_dashboard(p_search text,p_page int) returns jsonb
language sql stable security invoker set search_path = '' as $$ select studio_private.platform_dashboard($1,$2) $$;
create function public.platform_provision(p_request uuid,p_name text,p_slug text,p_timezone text,p_currency text,p_email text,p_initial_state text)
returns text language sql volatile security invoker set search_path = '' as $$ select studio_private.platform_provision($1,$2,$3,$4,$5,$6,$7) $$;
create function public.platform_manage_invitation(p_gym uuid,p_request uuid,p_expected uuid,p_email text,p_action text)
returns text language sql volatile security invoker set search_path = '' as $$ select studio_private.platform_manage_invitation($1,$2,$3,$4,$5) $$;
create function public.platform_accept(p_invitation uuid,p_name text)
returns text language sql volatile security invoker set search_path = '' as $$ select studio_private.platform_accept($1,$2) $$;
create function public.platform_gym_status(p_gym uuid,p_expected timestamptz,p_state text,p_reason text)
returns text language sql volatile security invoker set search_path = '' as $$ select studio_private.platform_gym_status($1,$2,$3,$4) $$;

revoke all on function public.platform_access(), public.platform_dashboard(text,int), public.platform_provision(uuid,text,text,text,text,text,text),
  public.platform_manage_invitation(uuid,uuid,uuid,text,text), public.platform_accept(uuid,text), public.platform_gym_status(uuid,timestamptz,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.platform_access(), public.platform_dashboard(text,int), public.platform_provision(uuid,text,text,text,text,text,text),
  public.platform_manage_invitation(uuid,uuid,uuid,text,text), public.platform_accept(uuid,text), public.platform_gym_status(uuid,timestamptz,text,text)
  to authenticated;
