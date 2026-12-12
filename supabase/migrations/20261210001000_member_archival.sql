create table studio_private.member_archival_events (
  gym_id uuid not null,
  member_id uuid not null,
  actor_id uuid not null,
  reason text not null check (reason=btrim(reason) and length(reason) between 1 and 500),
  archived_at timestamptz not null default clock_timestamp(),
  primary key (gym_id,member_id),
  foreign key (gym_id,member_id) references public.members(gym_id,id) on delete restrict,
  foreign key (gym_id,actor_id) references public.gym_members(gym_id,user_id) on delete restrict
);
alter table studio_private.member_archival_events enable row level security;
revoke all on studio_private.member_archival_events from public,anon,authenticated,service_role;

create role studio_member_archive_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_member_archive_writer to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_member_archive_writer;
grant studio_tenant_policy_reader,studio_attendance_writer to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text),studio_private.request_user_id(),
  studio_private.lock_attendance_visit(uuid,uuid) to studio_member_archive_writer;
revoke studio_tenant_policy_reader,studio_attendance_writer from current_user;

grant select(gym_id,id,status,updated_at),update(status) on public.members to studio_member_archive_writer;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_member_archive_writer;
grant select(gym_id,member_id,reason,archived_at),insert(gym_id,member_id,actor_id,reason) on studio_private.member_archival_events
  to studio_member_archive_writer;

create policy member_archive_read on public.members for select to studio_member_archive_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_archive_update on public.members for update to studio_member_archive_writer
  using (status='active' and studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check (status='archived' and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_archive_fence on studio_private.trainer_assignment_fences for all to studio_member_archive_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin')) with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_archive_event_insert on studio_private.member_archival_events for insert to studio_member_archive_writer
  with check (actor_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_archive_event_read on studio_private.member_archival_events for select to studio_member_archive_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));

grant create on schema studio_private to studio_member_archive_writer;
set role studio_member_archive_writer;
create function studio_private.archive_member(p_gym uuid,p_member uuid,p_expected timestamptz,p_reason text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare explanation text:=btrim(p_reason);
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_member is null or p_expected is null or not isfinite(p_expected)
    or explanation is null or length(explanation) not between 1 and 500 then return 'invalid'; end if;
  perform studio_private.lock_attendance_visit(p_gym,p_member);
  -- Assignment and booking changes use this gym-scoped fence.
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  update public.members set status='archived'
   where (gym_id,id)=(p_gym,p_member) and updated_at=p_expected and status='active';
  if not found then return 'stale'; end if;
  insert into studio_private.member_archival_events(gym_id,member_id,actor_id,reason)
    values(p_gym,p_member,studio_private.request_user_id(),explanation);
  return 'archived';
end $$;

create function studio_private.member_archive_details(p_gym uuid,p_member uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return (select jsonb_build_object('reason',reason,'archived_at',archived_at)
    from studio_private.member_archival_events where (gym_id,member_id)=(p_gym,p_member));
end $$;
reset role;
revoke create on schema studio_private from studio_member_archive_writer;
revoke studio_member_archive_writer from current_user;

create function public.archive_member(p_gym uuid,p_member uuid,p_expected timestamptz,p_reason text) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.archive_member($1,$2,$3,$4) $$;
create function public.member_archive_details(p_gym uuid,p_member uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.member_archive_details($1,$2) $$;
revoke all on function public.archive_member(uuid,uuid,timestamptz,text),studio_private.archive_member(uuid,uuid,timestamptz,text),
  public.member_archive_details(uuid,uuid),studio_private.member_archive_details(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.archive_member(uuid,uuid,timestamptz,text),studio_private.archive_member(uuid,uuid,timestamptz,text),
  public.member_archive_details(uuid,uuid),studio_private.member_archive_details(uuid,uuid)
  to authenticated;
