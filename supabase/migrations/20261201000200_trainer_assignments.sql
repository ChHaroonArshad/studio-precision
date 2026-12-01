create table public.trainer_assignments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  trainer_id uuid not null,
  assigned_at timestamptz not null default pg_catalog.clock_timestamp(),
  ended_at timestamptz,
  constraint trainer_assignment_member_fk foreign key (gym_id, member_id)
    references public.members (gym_id, id) on update restrict on delete restrict,
  constraint trainer_assignment_trainer_fk foreign key (gym_id, trainer_id)
    references public.gym_members (gym_id, user_id) on update restrict on delete restrict,
  constraint trainer_assignment_dates check (ended_at is null or ended_at >= assigned_at)
);
create unique index trainer_assignments_one_primary on public.trainer_assignments (gym_id, member_id) where ended_at is null;
create index trainer_assignments_member_history on public.trainer_assignments (gym_id, member_id, assigned_at desc, id);
create index trainer_assignments_trainer_history on public.trainer_assignments (gym_id, trainer_id, assigned_at desc, id);
create index trainer_assignments_trainer_active on public.trainer_assignments (gym_id, trainer_id, member_id) where ended_at is null;

alter table public.trainer_assignments enable row level security;
revoke all on public.trainer_assignments from public, anon, authenticated, service_role;

-- A write to this row serializes assignments and eligibility changes in one gym.
-- The row version also rejects stale snapshots under repeatable read or serializable.
create table studio_private.trainer_assignment_fences (
  gym_id uuid primary key references public.gyms (id) on update restrict on delete cascade
);
alter table studio_private.trainer_assignment_fences enable row level security;
revoke all on studio_private.trainer_assignment_fences from public, anon, authenticated, service_role;

create role studio_trainer_directory_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_trainer_assignment_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_trainer_lifecycle_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_trainer_directory_reader, studio_trainer_assignment_writer, studio_trainer_lifecycle_writer to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_trainer_directory_reader, studio_trainer_assignment_writer, studio_trainer_lifecycle_writer;
grant execute on function studio_private.request_user_id() to studio_trainer_directory_reader;
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid, text) to studio_trainer_directory_reader, studio_trainer_assignment_writer;
revoke studio_tenant_policy_reader from current_user;

grant select (gym_id, user_id, role, status) on public.gym_members to studio_trainer_directory_reader, studio_trainer_assignment_writer;
grant select (id, full_name) on public.profiles to studio_trainer_directory_reader;
grant select (gym_id, id, full_name, member_number, status) on public.members to studio_trainer_directory_reader;
grant select (gym_id, id, status) on public.members to studio_trainer_assignment_writer;
grant select (id, gym_id, member_id, trainer_id, assigned_at, ended_at) on public.trainer_assignments to studio_trainer_directory_reader;
grant select (id, gym_id, member_id, trainer_id, assigned_at, ended_at),
  insert (gym_id, member_id, trainer_id, assigned_at), update (ended_at)
  on public.trainer_assignments to studio_trainer_assignment_writer;
grant select (gym_id, member_id, trainer_id, assigned_at, ended_at), update (ended_at)
  on public.trainer_assignments to studio_trainer_lifecycle_writer;
grant select (gym_id), insert (gym_id), update (gym_id) on studio_private.trainer_assignment_fences
  to studio_trainer_assignment_writer, studio_trainer_lifecycle_writer;

create policy trainer_fence_admin on studio_private.trainer_assignment_fences for all to studio_trainer_assignment_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy trainer_fence_lifecycle on studio_private.trainer_assignment_fences for all to studio_trainer_lifecycle_writer
  using (true) with check (true);

create policy trainer_directory_roster on public.gym_members for select to studio_trainer_directory_reader
  using (role = 'trainer' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy trainer_directory_profile on public.profiles for select to studio_trainer_directory_reader
  using (exists (select 1 from public.gym_members as roster where roster.user_id = profiles.id));
create policy trainer_directory_assignments on public.trainer_assignments for select to studio_trainer_directory_reader
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin') or (
    ended_at is null and trainer_id = (select studio_private.request_user_id())
    and studio_private.has_active_gym_access(gym_id, 'trainer')
  ));
create policy trainer_directory_members on public.members for select to studio_trainer_directory_reader
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin') or (
    status = 'active' and studio_private.has_active_gym_access(gym_id, 'trainer')
    and exists (select 1 from public.trainer_assignments as a where a.gym_id = members.gym_id
      and a.member_id = members.id and a.ended_at is null and a.trainer_id = (select studio_private.request_user_id()))
  ));

create policy trainer_writer_roster on public.gym_members for select to studio_trainer_assignment_writer
  using (role = 'trainer' and status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy trainer_writer_members on public.members for select to studio_trainer_assignment_writer
  using (status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy trainer_writer_assignments on public.trainer_assignments for select to studio_trainer_assignment_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy trainer_writer_insert on public.trainer_assignments for insert to studio_trainer_assignment_writer
  with check (ended_at is null and studio_private.has_active_gym_access(gym_id, 'gym_admin')
    and exists (select 1 from public.members as member where member.gym_id = trainer_assignments.gym_id
      and member.id = trainer_assignments.member_id and member.status = 'active')
    and exists (select 1 from public.gym_members as roster where roster.gym_id = trainer_assignments.gym_id
      and roster.user_id = trainer_assignments.trainer_id and roster.role = 'trainer' and roster.status = 'active'));
create policy trainer_writer_end on public.trainer_assignments for update to studio_trainer_assignment_writer
  using (ended_at is null and studio_private.has_active_gym_access(gym_id, 'gym_admin'))
  with check (ended_at is not null and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy trainer_lifecycle_read on public.trainer_assignments for select to studio_trainer_lifecycle_writer
  using (true);
create policy trainer_lifecycle_end on public.trainer_assignments for update to studio_trainer_lifecycle_writer
  using (ended_at is null) with check (ended_at is not null);

create function studio_private.end_trainer_assignments_on_ineligibility()
returns trigger
language plpgsql volatile security definer set search_path = ''
as $function$
begin
  -- The tenant and identity come from the trusted row that is becoming ineligible.
  insert into studio_private.trainer_assignment_fences (gym_id) values (old.gym_id)
  on conflict (gym_id) do update set gym_id = excluded.gym_id;

  if tg_relid = 'public.gym_members'::pg_catalog.regclass then
    update public.trainer_assignments set ended_at = greatest(pg_catalog.clock_timestamp(), assigned_at)
    where gym_id = old.gym_id and trainer_id = old.user_id and ended_at is null;
  elsif tg_relid = 'public.members'::pg_catalog.regclass then
    update public.trainer_assignments set ended_at = greatest(pg_catalog.clock_timestamp(), assigned_at)
    where gym_id = old.gym_id and member_id = old.id and ended_at is null;
  else
    raise exception 'Unexpected trainer assignment lifecycle source' using errcode = '42501';
  end if;
  return null;
end;
$function$;

revoke all on function studio_private.end_trainer_assignments_on_ineligibility() from public, anon, authenticated, service_role;
create trigger trainer_assignments_end_on_trainer_change after update of status, role on public.gym_members
  for each row when (old.role = 'trainer' and old.status = 'active' and (new.status <> 'active' or new.role <> 'trainer'))
  execute function studio_private.end_trainer_assignments_on_ineligibility();
create trigger trainer_assignments_end_on_member_archive after update of status on public.members
  for each row when (old.status = 'active' and new.status <> 'active')
  execute function studio_private.end_trainer_assignments_on_ineligibility();

create function studio_private.trainer_roster(p_gym_id uuid, p_trainer_id uuid, p_active_only boolean, p_offset integer, p_limit integer)
returns table (trainer_id uuid, trainer_name text, trainer_status text, member_count bigint)
language sql stable security definer set search_path = ''
as $function$
  select roster.user_id, profile.full_name, roster.status, case when roster.status = 'revoked' then 0 else (
    select pg_catalog.count(*) from public.trainer_assignments as assignment
    join public.members as member on member.gym_id = assignment.gym_id and member.id = assignment.member_id
    where assignment.gym_id = roster.gym_id and assignment.trainer_id = roster.user_id
      and assignment.ended_at is null and member.status = 'active'
  ) end
  from public.gym_members as roster
  left join public.profiles as profile on profile.id = roster.user_id
  where roster.gym_id = p_gym_id and roster.role = 'trainer'
    and studio_private.has_active_gym_access(p_gym_id, 'gym_admin')
    and (p_trainer_id is null or roster.user_id = p_trainer_id)
    and (p_active_only is not true or roster.status = 'active')
  order by profile.full_name nulls last, roster.user_id
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 101);
$function$;

create function studio_private.trainer_assignment_members(
  p_gym_id uuid, p_trainer_id uuid, p_member_id uuid, p_history boolean, p_query text, p_offset integer, p_limit integer
)
returns table (assignment_id uuid, trainer_id uuid, trainer_name text, trainer_status text, member_id uuid,
  full_name text, member_number text, member_status text, assigned_at timestamptz, ended_at timestamptz, total_count bigint)
language sql stable security definer set search_path = ''
as $function$
  with scope as materialized (
    select studio_private.has_active_gym_access(p_gym_id, 'gym_admin') as is_admin,
      studio_private.has_active_gym_access(p_gym_id, 'trainer') as is_trainer,
      studio_private.request_user_id() as actor_id
  ), matches as (
    select assignment.id as assignment_id,
      case when scope.is_admin then assignment.trainer_id end as trainer_id,
      profile.full_name as trainer_name, roster.status as trainer_status,
      member.id as member_id, member.full_name, member.member_number, member.status as member_status,
      assignment.assigned_at, assignment.ended_at, pg_catalog.count(*) over () as total_count
    from scope
    join public.trainer_assignments as assignment on assignment.gym_id = p_gym_id
    join public.members as member on member.gym_id = assignment.gym_id and member.id = assignment.member_id
    left join public.gym_members as roster on scope.is_admin and roster.gym_id = assignment.gym_id and roster.user_id = assignment.trainer_id
    left join public.profiles as profile on profile.id = roster.user_id
    where (p_member_id is null or member.id = p_member_id)
      and (
        (scope.is_admin and (p_trainer_id is null or assignment.trainer_id = p_trainer_id)
          and ((p_history is true and assignment.ended_at is not null) or (p_history is not true and assignment.ended_at is null)))
        or (scope.is_trainer and p_trainer_id is null and p_history is not true
          and assignment.trainer_id = scope.actor_id and assignment.ended_at is null and member.status = 'active')
      )
      -- Literal substring matching avoids wildcard and filter grammar injection.
      and (coalesce(p_query, '') = '' or (pg_catalog.char_length(p_query) <= 200 and (
        pg_catalog.strpos(pg_catalog.lower(member.full_name), pg_catalog.lower(p_query)) > 0
        or pg_catalog.strpos(pg_catalog.lower(member.member_number), pg_catalog.lower(p_query)) > 0
      )))
  )
  select * from matches
  order by ended_at desc nulls last, full_name, member_number, assignment_id
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 21);
$function$;

create function studio_private.change_trainer_assignment(p_gym_id uuid, p_member_id uuid, p_trainer_id uuid, p_expected_assignment_id uuid)
returns text
language plpgsql volatile security definer set search_path = ''
as $function$
declare
  current_id uuid;
  current_trainer uuid;
  started_at timestamptz;
  changed_at timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym_id, 'gym_admin') then
    raise exception 'Trainer assignment access denied' using errcode = '42501';
  end if;
  if p_member_id is null then return 'not_eligible'; end if;

  -- Wait for status transitions in this gym, then recheck eligibility and the expected primary assignment.
  insert into studio_private.trainer_assignment_fences (gym_id) values (p_gym_id)
  on conflict (gym_id) do update set gym_id = excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym_id, 'gym_admin') then
    raise exception 'Trainer assignment access denied' using errcode = '42501';
  end if;

  select assignment.id, assignment.trainer_id, assignment.assigned_at into current_id, current_trainer, started_at
  from public.trainer_assignments as assignment
  where assignment.gym_id = p_gym_id and assignment.member_id = p_member_id and assignment.ended_at is null;
  if current_id is distinct from p_expected_assignment_id then return 'conflict'; end if;

  if p_trainer_id is not null and (not exists (
    select 1 from public.members as member where member.gym_id = p_gym_id and member.id = p_member_id and member.status = 'active'
  ) or not exists (
    select 1 from public.gym_members as roster where roster.gym_id = p_gym_id and roster.user_id = p_trainer_id
      and roster.role = 'trainer' and roster.status = 'active'
  )) then return 'not_eligible'; end if;
  if p_trainer_id is not distinct from current_trainer then return 'unchanged'; end if;

  changed_at := greatest(pg_catalog.clock_timestamp(), started_at);
  if current_id is not null then
    update public.trainer_assignments set ended_at = changed_at
    where id = current_id and gym_id = p_gym_id and member_id = p_member_id and ended_at is null;
    if not found then return 'conflict'; end if;
  end if;
  if p_trainer_id is not null then
    insert into public.trainer_assignments (gym_id, member_id, trainer_id, assigned_at)
    values (p_gym_id, p_member_id, p_trainer_id, changed_at);
    return 'assigned';
  end if;
  return 'ended';
end;
$function$;

revoke all on function studio_private.trainer_roster(uuid, uuid, boolean, integer, integer),
  studio_private.trainer_assignment_members(uuid, uuid, uuid, boolean, text, integer, integer),
  studio_private.change_trainer_assignment(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function studio_private.trainer_roster(uuid, uuid, boolean, integer, integer),
  studio_private.trainer_assignment_members(uuid, uuid, uuid, boolean, text, integer, integer),
  studio_private.change_trainer_assignment(uuid, uuid, uuid, uuid) to authenticated;
grant create on schema studio_private to studio_trainer_directory_reader, studio_trainer_assignment_writer, studio_trainer_lifecycle_writer;
alter function studio_private.trainer_roster(uuid, uuid, boolean, integer, integer) owner to studio_trainer_directory_reader;
alter function studio_private.trainer_assignment_members(uuid, uuid, uuid, boolean, text, integer, integer) owner to studio_trainer_directory_reader;
alter function studio_private.change_trainer_assignment(uuid, uuid, uuid, uuid) owner to studio_trainer_assignment_writer;
alter function studio_private.end_trainer_assignments_on_ineligibility() owner to studio_trainer_lifecycle_writer;
revoke create on schema studio_private from studio_trainer_directory_reader, studio_trainer_assignment_writer, studio_trainer_lifecycle_writer;
revoke studio_trainer_directory_reader, studio_trainer_assignment_writer, studio_trainer_lifecycle_writer from current_user;

do $verify_trainer_roles$
declare restricted_role text;
begin
  foreach restricted_role in array array['studio_trainer_directory_reader', 'studio_trainer_assignment_writer', 'studio_trainer_lifecycle_writer'] loop
    if not pg_catalog.has_schema_privilege(restricted_role, 'public', 'USAGE')
      or not pg_catalog.has_schema_privilege(restricted_role, 'studio_private', 'USAGE')
      or pg_catalog.has_schema_privilege(restricted_role, 'public', 'CREATE')
      or pg_catalog.has_schema_privilege(restricted_role, 'studio_private', 'CREATE')
      or (restricted_role <> 'studio_trainer_lifecycle_writer'
        and not pg_catalog.has_function_privilege(restricted_role, 'studio_private.has_active_gym_access(uuid,text)', 'EXECUTE'))
    then raise exception 'Unexpected trainer operation privileges' using errcode = '42501'; end if;
  end loop;
  if not pg_catalog.has_function_privilege('studio_trainer_directory_reader', 'studio_private.request_user_id()', 'EXECUTE')
  then raise exception 'Trainer directory identity helper is unavailable' using errcode = '42501'; end if;
end;
$verify_trainer_roles$;

create function public.trainer_roster(p_gym_id uuid, p_trainer_id uuid default null, p_active_only boolean default false,
  p_offset integer default 0, p_limit integer default 21)
returns table (trainer_id uuid, trainer_name text, trainer_status text, member_count bigint)
language sql stable security invoker set search_path = ''
as $function$ select * from studio_private.trainer_roster($1, $2, $3, $4, $5); $function$;

create function public.trainer_assignment_members(p_gym_id uuid, p_trainer_id uuid default null, p_member_id uuid default null,
  p_history boolean default false, p_query text default '', p_offset integer default 0, p_limit integer default 21)
returns table (assignment_id uuid, trainer_id uuid, trainer_name text, trainer_status text, member_id uuid,
  full_name text, member_number text, member_status text, assigned_at timestamptz, ended_at timestamptz, total_count bigint)
language sql stable security invoker set search_path = ''
as $function$ select * from studio_private.trainer_assignment_members($1, $2, $3, $4, $5, $6, $7); $function$;

create function public.change_trainer_assignment(p_gym_id uuid, p_member_id uuid, p_trainer_id uuid, p_expected_assignment_id uuid)
returns text
language sql volatile security invoker set search_path = ''
as $function$ select studio_private.change_trainer_assignment($1, $2, $3, $4); $function$;

revoke all on function public.trainer_roster(uuid, uuid, boolean, integer, integer),
  public.trainer_assignment_members(uuid, uuid, uuid, boolean, text, integer, integer),
  public.change_trainer_assignment(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.trainer_roster(uuid, uuid, boolean, integer, integer),
  public.trainer_assignment_members(uuid, uuid, uuid, boolean, text, integer, integer),
  public.change_trainer_assignment(uuid, uuid, uuid, uuid) to authenticated;
