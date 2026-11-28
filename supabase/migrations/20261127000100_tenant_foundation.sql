create table public.gyms (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  name text not null check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and pg_catalog.char_length(slug) <= 80),
  status text not null check (status in ('active', 'suspended')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on update restrict on delete restrict,
  full_name text not null check (pg_catalog.char_length(pg_catalog.btrim(full_name)) between 1 and 200),
  phone text check (pg_catalog.char_length(pg_catalog.btrim(phone)) between 1 and 40),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table public.gym_members (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on update restrict on delete restrict,
  user_id uuid not null references auth.users (id) on update restrict on delete restrict,
  role text not null check (role in ('gym_admin', 'trainer', 'member')),
  status text not null check (status in ('active', 'revoked')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint gym_members_gym_user_key unique (gym_id, user_id)
);

create index gym_members_user_gym_idx on public.gym_members (user_id, gym_id);

create table public.members (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on update restrict on delete restrict,
  user_id uuid,
  member_number text not null check (
    pg_catalog.char_length(member_number) between 1 and 60 and member_number = pg_catalog.btrim(member_number)
  ),
  full_name text not null check (pg_catalog.char_length(pg_catalog.btrim(full_name)) between 1 and 200),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint members_gym_number_key unique (gym_id, member_number),
  -- A null user ID represents a walk-in. A populated link must belong to this gym.
  constraint members_gym_user_fk foreign key (gym_id, user_id)
    references public.gym_members (gym_id, user_id) match simple on update restrict on delete restrict
);

create index members_gym_user_idx on public.members (gym_id, user_id) where user_id is not null;

alter table public.gyms enable row level security;
alter table public.profiles enable row level security;
alter table public.gym_members enable row level security;
alter table public.members enable row level security;

-- Keep the foundation inaccessible to API roles until application grants are approved.
revoke all on table public.gyms, public.profiles, public.gym_members, public.members
  from public, anon, authenticated, service_role;

-- Keep this schema out of the Supabase Data API's exposed schemas.
create schema studio_private;
revoke all on schema studio_private from public, anon, authenticated, service_role;
grant usage on schema studio_private to authenticated;

create role studio_tenant_policy_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
-- Temporary membership lets the trusted executor transfer ownership. PostgreSQL
-- 16+ gives a role creator admin rights, but not SET ROLE by default.
grant studio_tenant_policy_reader to current_user;
grant usage on schema public, studio_private to studio_tenant_policy_reader;
grant select (id, status) on table public.gyms to studio_tenant_policy_reader;
grant select (gym_id, user_id, role, status) on table public.gym_members to studio_tenant_policy_reader;

-- The hosted migrator can use auth.uid() but may not re-grant managed Auth
-- privileges. Keep that dependency in this parameterless identity adapter.
create function studio_private.request_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid();
$function$;

revoke all on function studio_private.request_user_id() from public, anon, authenticated, service_role;
grant execute on function studio_private.request_user_id() to studio_tenant_policy_reader;

-- These policies apply only to the definer role and never call the helper.
create policy gyms_policy_reader_select on public.gyms
  for select to studio_tenant_policy_reader using (status = 'active');

create policy gym_members_policy_reader_select on public.gym_members
  for select to studio_tenant_policy_reader using (user_id = (select studio_private.request_user_id()));

create function studio_private.has_active_gym_access(target_gym_id uuid, required_role text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.gym_members as membership
    join public.gyms as gym on gym.id = membership.gym_id
    where membership.gym_id = target_gym_id
      and membership.user_id = (select studio_private.request_user_id())
      and membership.status = 'active'
      and gym.status = 'active'
      and (required_role is null or membership.role = required_role)
  );
$function$;

revoke all on function studio_private.has_active_gym_access(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function studio_private.has_active_gym_access(uuid, text) to authenticated;
grant create on schema studio_private to studio_tenant_policy_reader;
alter function studio_private.has_active_gym_access(uuid, text) owner to studio_tenant_policy_reader;
revoke create on schema studio_private from studio_tenant_policy_reader;
revoke studio_tenant_policy_reader from current_user;

-- GRANT can warn without applying a privilege. Verify the reader's effective access.
do $verify_policy_reader$
begin
  if not pg_catalog.has_schema_privilege('studio_tenant_policy_reader', 'public', 'USAGE')
    or not pg_catalog.has_schema_privilege('studio_tenant_policy_reader', 'studio_private', 'USAGE') then
    raise exception 'studio_tenant_policy_reader requires USAGE on public and studio_private'
      using errcode = '42501';
  end if;

  if pg_catalog.has_schema_privilege('studio_tenant_policy_reader', 'public', 'CREATE')
    or pg_catalog.has_schema_privilege('studio_tenant_policy_reader', 'studio_private', 'CREATE') then
    raise exception 'studio_tenant_policy_reader must not have CREATE on public or studio_private'
      using errcode = '42501';
  end if;
end;
$verify_policy_reader$;

create policy gyms_active_members_select on public.gyms
  for select to authenticated
  using (studio_private.has_active_gym_access(id));

create policy profiles_self_select on public.profiles
  for select to authenticated using (id = (select auth.uid()));

create policy profiles_self_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy gym_members_self_select on public.gym_members
  for select to authenticated
  using (user_id = (select auth.uid()) and studio_private.has_active_gym_access(gym_id));

create policy gym_members_admin_roster_select on public.gym_members
  for select to authenticated
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create policy members_admin_select on public.members
  for select to authenticated
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create policy members_customer_self_select on public.members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and status = 'active'
    and studio_private.has_active_gym_access(gym_id, 'member')
  );

create policy members_admin_insert_walk_in on public.members
  for insert to authenticated
  with check (
    user_id is null
    and status = 'active'
    and studio_private.has_active_gym_access(gym_id, 'gym_admin')
  );

create policy members_admin_update_active on public.members
  for update to authenticated
  using (status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'))
  with check (status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create function studio_private.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  new.updated_at := pg_catalog.statement_timestamp();
  return new;
end;
$function$;

revoke all on function studio_private.touch_updated_at() from public, anon, authenticated, service_role;

create trigger gyms_touch_updated_at before update on public.gyms
  for each row execute function studio_private.touch_updated_at();
create trigger profiles_touch_updated_at before update on public.profiles
  for each row execute function studio_private.touch_updated_at();
create trigger gym_members_touch_updated_at before update on public.gym_members
  for each row execute function studio_private.touch_updated_at();
create trigger members_touch_updated_at before update on public.members
  for each row execute function studio_private.touch_updated_at();
