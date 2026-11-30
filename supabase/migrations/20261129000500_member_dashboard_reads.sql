-- A permanent Auth identity can have one active customer record per gym.
create unique index members_one_active_link_per_gym on public.members (gym_id, user_id)
  where user_id is not null and status = 'active';

-- Keep existing ACLs and ownership. Anonymous Auth JWTs also use the
-- authenticated database role, so reject that identity in every tenant check.
create or replace function studio_private.request_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select case when (
    nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'is_anonymous'
  ) is distinct from 'true' then auth.uid() end;
$function$;

-- The inner query uses the existing authenticated members policy. That
-- policy checks both auth.uid() and the active Member role without consulting
-- this table. The explicit role check also keeps Admin and Member paths separate.
create policy membership_assignment_member_read on public.membership_assignments
  for select to authenticated
  using (
    studio_private.has_active_gym_access(gym_id, 'member')
    and exists (
      select 1 from public.members as member
      where member.gym_id = membership_assignments.gym_id
        and member.id = membership_assignments.member_id and member.status = 'active'
    )
  );

-- Keep profiles, Auth links and Gym Settings columns behind a narrow read
-- operation. Its owner has no write, table ownership or RLS bypass privileges.
create role studio_member_dashboard_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_member_dashboard_reader to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_member_dashboard_reader;
grant select (id, full_name) on public.profiles to studio_member_dashboard_reader;
grant select (gym_id, id, user_id, status) on public.members to studio_member_dashboard_reader;
grant select (gym_id, timezone) on public.gym_settings to studio_member_dashboard_reader;
grant execute on function studio_private.request_user_id() to studio_member_dashboard_reader;
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid, text) to studio_member_dashboard_reader;
revoke studio_tenant_policy_reader from current_user;

create policy member_dashboard_profile_read on public.profiles for select to studio_member_dashboard_reader
  using (id = (select studio_private.request_user_id()));
create policy member_dashboard_link_read on public.members for select to studio_member_dashboard_reader
  using (user_id = (select studio_private.request_user_id()) and status = 'active'
    and studio_private.has_active_gym_access(gym_id, 'member'));
create policy member_dashboard_timezone_read on public.gym_settings for select to studio_member_dashboard_reader
  using (studio_private.has_active_gym_access(gym_id, 'member'));

create function studio_private.member_dashboard_context(p_gym_id uuid)
returns table (full_name text, member_id uuid, timezone text)
language sql
stable
security definer
set search_path = ''
as $function$
  select profile.full_name, member.id, settings.timezone
  from (select studio_private.request_user_id() as user_id) as actor
  left join public.profiles as profile on profile.id = actor.user_id
  left join public.members as member
    on member.gym_id = p_gym_id and member.user_id = actor.user_id and member.status = 'active'
  left join public.gym_settings as settings on settings.gym_id = p_gym_id
  where actor.user_id is not null and studio_private.has_active_gym_access(p_gym_id, 'member');
$function$;

revoke all on function studio_private.member_dashboard_context(uuid) from public, anon, authenticated, service_role;
grant execute on function studio_private.member_dashboard_context(uuid) to authenticated;
grant create on schema studio_private to studio_member_dashboard_reader;
alter function studio_private.member_dashboard_context(uuid) owner to studio_member_dashboard_reader;
revoke create on schema studio_private from studio_member_dashboard_reader;
revoke studio_member_dashboard_reader from current_user;

create function public.member_dashboard_context(p_gym_id uuid)
returns table (full_name text, member_id uuid, timezone text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select context.full_name, context.member_id, context.timezone
  from studio_private.member_dashboard_context($1) as context;
$function$;

revoke all on function public.member_dashboard_context(uuid) from public, anon, authenticated, service_role;
grant execute on function public.member_dashboard_context(uuid) to authenticated;
