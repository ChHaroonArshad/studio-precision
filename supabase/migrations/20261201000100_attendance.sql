create table public.attendance (
  gym_id uuid not null,
  member_id uuid not null,
  timezone text not null,
  checked_in_at timestamptz not null default pg_catalog.statement_timestamp(),
  attendance_date date generated always as ((checked_in_at at time zone timezone)::date) stored,
  constraint attendance_pkey primary key (gym_id, member_id, attendance_date),
  constraint attendance_member_fk foreign key (gym_id, member_id)
    references public.members (gym_id, id) on update restrict on delete restrict
);
create index attendance_daily_order on public.attendance
  (gym_id, attendance_date desc, checked_in_at desc, member_id);
alter table public.attendance enable row level security;
revoke all on public.attendance from public, anon, authenticated, service_role;
grant select (gym_id, member_id, attendance_date, checked_in_at, timezone)
  on public.attendance to authenticated;

create policy attendance_admin_read on public.attendance for select to authenticated
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy attendance_member_read on public.attendance for select to authenticated
  using (
    studio_private.has_active_gym_access(gym_id, 'member')
    and exists (
      select 1 from public.members as member
      where member.gym_id = attendance.gym_id and member.id = attendance.member_id and member.status = 'active'
    )
  );

create role studio_attendance_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_attendance_writer to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_attendance_writer;
grant select (gym_id, id, status) on public.members to studio_attendance_writer;
grant select (gym_id, timezone) on public.gym_settings to studio_attendance_writer;
grant select (attendance_date), insert (gym_id, member_id, timezone)
  on public.attendance to studio_attendance_writer;

grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid, text) to studio_attendance_writer;
revoke studio_tenant_policy_reader from current_user;

create policy attendance_writer_active_member on public.members for select to studio_attendance_writer
  using (status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy attendance_writer_gym_settings on public.gym_settings for select to studio_attendance_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy attendance_writer_insert on public.attendance for insert to studio_attendance_writer
  with check (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy attendance_writer_return_date on public.attendance for select to studio_attendance_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create function studio_private.record_attendance(p_gym_id uuid, p_member_id uuid, p_expected_date date)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  outcome text;
begin
  if not studio_private.has_active_gym_access(p_gym_id, 'gym_admin') then
    raise exception 'Attendance access denied' using errcode = '42501';
  end if;

  -- Eligibility and timezone share the INSERT snapshot. Both the generated date
  -- and the stale-form guard use the same server statement timestamp.
  with eligible as materialized (
    select member.gym_id, member.id, settings.timezone,
      (pg_catalog.statement_timestamp() at time zone settings.timezone)::date as local_date
    from public.members as member
    join public.gym_settings as settings on settings.gym_id = member.gym_id
    where member.gym_id = p_gym_id and member.id = p_member_id and member.status = 'active'
  ), inserted as (
    insert into public.attendance (gym_id, member_id, timezone)
    select gym_id, id, timezone from eligible where local_date = p_expected_date
    -- The primary key is the only unique constraint. Omitting the arbiter
    -- avoids granting the writer SELECT on the identity columns.
    on conflict do nothing
    returning attendance_date
  )
  select case
    when exists (select 1 from inserted) then 'recorded'
    when exists (select 1 from eligible where local_date = p_expected_date) then 'already_checked_in'
    when exists (select 1 from eligible) then 'date_changed'
    else 'not_eligible'
  end into outcome;
  return outcome;
end;
$function$;

revoke all on function studio_private.record_attendance(uuid, uuid, date) from public, anon, authenticated, service_role;
grant execute on function studio_private.record_attendance(uuid, uuid, date) to authenticated;
grant create on schema studio_private to studio_attendance_writer;
alter function studio_private.record_attendance(uuid, uuid, date) owner to studio_attendance_writer;
revoke create on schema studio_private from studio_attendance_writer;
revoke studio_attendance_writer from current_user;

do $verify_attendance_writer$
begin
  if not pg_catalog.has_schema_privilege('studio_attendance_writer', 'public', 'USAGE')
    or not pg_catalog.has_schema_privilege('studio_attendance_writer', 'studio_private', 'USAGE')
    or pg_catalog.has_schema_privilege('studio_attendance_writer', 'public', 'CREATE')
    or pg_catalog.has_schema_privilege('studio_attendance_writer', 'studio_private', 'CREATE')
    or not pg_catalog.has_function_privilege('studio_attendance_writer',
      'studio_private.has_active_gym_access(uuid,text)', 'EXECUTE') then
    raise exception 'Unexpected attendance writer privileges' using errcode = '42501';
  end if;
end;
$verify_attendance_writer$;

create function public.record_attendance(p_gym_id uuid, p_member_id uuid, p_expected_date date)
returns text
language sql
volatile
security invoker
set search_path = ''
as $function$
  select studio_private.record_attendance($1, $2, $3);
$function$;
revoke all on function public.record_attendance(uuid, uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.record_attendance(uuid, uuid, date) to authenticated;
