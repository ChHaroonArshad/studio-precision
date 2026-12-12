-- Activation is explicit per gym. Existing check-ins retain their recorded date and unknown duration.
alter table public.gym_settings
  add column attendance_visits_enabled boolean not null default false,
  add column attendance_grace_days smallint not null default 0 check(attendance_grace_days between 0 and 7);
alter table public.attendance
  add column session_tracked boolean not null default false,
  add column checked_out_at timestamptz,
  add constraint attendance_checkout_after_entry check(checked_out_at is null or (session_tracked and checked_out_at>=checked_in_at));
create unique index attendance_one_open_visit on public.attendance(gym_id,member_id)
  where session_tracked and checked_out_at is null;
create index attendance_open_queue on public.attendance(gym_id,checked_in_at,member_id)
  where session_tracked and checked_out_at is null;

create table studio_private.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null, member_id uuid not null, attendance_date date not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  previous_in timestamptz not null, previous_out timestamptz,
  revised_in timestamptz not null, revised_out timestamptz,
  reason text not null check(length(btrim(reason)) between 1 and 500),
  occurred_at timestamptz not null default clock_timestamp(),
  foreign key(gym_id,member_id,attendance_date) references public.attendance(gym_id,member_id,attendance_date) on delete restrict
);
alter table studio_private.attendance_corrections enable row level security;
revoke all on studio_private.attendance_corrections from public,anon,authenticated,service_role;

grant studio_attendance_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_attendance_writer;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id() to studio_attendance_writer;
revoke studio_tenant_policy_reader from current_user;
grant select(attendance_visits_enabled,attendance_grace_days) on public.gym_settings to studio_attendance_writer;
grant select(gym_id,member_id,starts_on,ends_before) on public.membership_assignments to studio_attendance_writer;
grant select(full_name,member_number) on public.members to studio_attendance_writer;
grant select(gym_id,member_id,checked_in_at,timezone,session_tracked,checked_out_at),
  insert(checked_in_at,session_tracked),update(checked_in_at,checked_out_at) on public.attendance to studio_attendance_writer;
grant insert(gym_id,member_id,attendance_date,actor_id,previous_in,previous_out,revised_in,revised_out,reason)
  on studio_private.attendance_corrections to studio_attendance_writer;
grant select(session_tracked,checked_out_at) on public.attendance to authenticated;
create policy attendance_eligible_term on public.membership_assignments for select to studio_attendance_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy attendance_open_member_identity on public.members for select to studio_attendance_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin') and exists(select 1 from public.attendance a
    where a.gym_id=members.gym_id and a.member_id=members.id and a.session_tracked and a.checked_out_at is null));
create policy attendance_update_session on public.attendance for update to studio_attendance_writer
  using(session_tracked and studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check(session_tracked and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy attendance_correction_append on studio_private.attendance_corrections for insert to studio_attendance_writer
  with check(actor_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id,'gym_admin'));

set role studio_attendance_writer;
create function studio_private.lock_attendance_visit(p_gym uuid,p_member uuid) returns void language plpgsql volatile set search_path='' as $$
begin
  if p_gym is null or p_member is null then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_gym::text||':'||p_member::text,811701));
end $$;
revoke all on function studio_private.lock_attendance_visit(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function studio_private.record_attendance(p_gym_id uuid,p_member_id uuid,p_expected_date date)
returns text language plpgsql volatile security definer set search_path='' as $$
declare settings record; moment timestamptz; local_day date; outcome text;
begin
  if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;
  select timezone,attendance_visits_enabled,attendance_grace_days into settings from public.gym_settings where gym_id=p_gym_id;
  if not found then return 'not_eligible'; end if;
  if settings.attendance_visits_enabled then
    perform studio_private.lock_attendance_visit(p_gym_id,p_member_id);
    if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;
    select timezone,attendance_visits_enabled,attendance_grace_days into settings from public.gym_settings where gym_id=p_gym_id;
    if not found or not settings.attendance_visits_enabled then return 'not_eligible'; end if;
    moment:=clock_timestamp();
    local_day:=(moment at time zone settings.timezone)::date;
    if local_day is distinct from p_expected_date then return 'date_changed'; end if;
    if not exists(select from public.members m where m.gym_id=p_gym_id and m.id=p_member_id and m.status='active')
      then return 'not_eligible'; end if;
    if exists(select from public.attendance a where a.gym_id=p_gym_id and a.member_id=p_member_id and a.attendance_date=local_day)
      then return 'already_checked_in'; end if;
    if exists(select from public.attendance a where a.gym_id=p_gym_id and a.member_id=p_member_id and a.session_tracked and a.checked_out_at is null)
      then return 'previous_visit_open'; end if;
    if not exists(select from public.membership_assignments t where t.gym_id=p_gym_id and t.member_id=p_member_id
      and t.starts_on<=local_day and t.ends_before>local_day-settings.attendance_grace_days::integer)
      then return 'membership_ineligible'; end if;
    insert into public.attendance(gym_id,member_id,timezone,checked_in_at,session_tracked)
      values(p_gym_id,p_member_id,settings.timezone,moment,true) on conflict do nothing;
    return case when found then 'recorded' else 'already_checked_in' end;
  end if;

  -- Retain the existing daily check-in behavior for gyms still on the original policy.
  with eligible as materialized (
    select m.gym_id,m.id,s.timezone,(statement_timestamp() at time zone s.timezone)::date as local_date
    from public.members m join public.gym_settings s on s.gym_id=m.gym_id
    where m.gym_id=p_gym_id and m.id=p_member_id and m.status='active' and not s.attendance_visits_enabled
  ), inserted as (
    insert into public.attendance(gym_id,member_id,timezone)
    select gym_id,id,timezone from eligible where local_date=p_expected_date on conflict do nothing returning attendance_date
  )
  select case when exists(select from inserted) then 'recorded'
    when exists(select from eligible where local_date=p_expected_date) then 'already_checked_in'
    when exists(select from eligible) then 'date_changed' else 'not_eligible' end into outcome;
  return outcome;
end $$;

create function studio_private.close_attendance_visit(p_gym uuid,p_member uuid,p_day date,p_expected_start timestamptz)
returns text language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  perform studio_private.lock_attendance_visit(p_gym,p_member);
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  update public.attendance set checked_out_at=clock_timestamp()
    where gym_id=p_gym and member_id=p_member and attendance_date=p_day and checked_in_at=p_expected_start
      and session_tracked and checked_out_at is null and checked_in_at<=clock_timestamp();
  return case when found then 'closed' else 'stale' end;
end $$;

create function studio_private.correct_attendance_visit(p_gym uuid,p_member uuid,p_day date,p_expected_start timestamptz,
  p_expected_end timestamptz,p_start timestamptz,p_end timestamptz,p_reason text)
returns text language plpgsql volatile security definer set search_path='' as $$
declare visit record; moment timestamptz; actor uuid;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  perform studio_private.lock_attendance_visit(p_gym,p_member);
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  actor:=studio_private.request_user_id();
  moment:=clock_timestamp();
  if actor is null or p_reason is null or length(btrim(p_reason)) not between 1 and 500
    or p_reason ~ '[[:cntrl:]]' or p_start is null or not isfinite(p_start) or p_start>moment
    or (p_end is not null and (not isfinite(p_end) or p_end<p_start or p_end>moment)) then return 'invalid'; end if;
  select checked_in_at,checked_out_at,timezone into visit from public.attendance
    where gym_id=p_gym and member_id=p_member and attendance_date=p_day and session_tracked;
  if not found or visit.checked_in_at is distinct from p_expected_start or visit.checked_out_at is distinct from p_expected_end
    then return 'stale'; end if;
  if (p_start at time zone visit.timezone)::date is distinct from p_day or (visit.checked_out_at is not null and p_end is null)
    then return 'invalid'; end if;
  if exists(select from public.attendance a where a.gym_id=p_gym and a.member_id=p_member and a.session_tracked
    and a.attendance_date<>p_day and tstzrange(a.checked_in_at,a.checked_out_at,'[)') && tstzrange(p_start,p_end,'[)'))
    then return 'overlap'; end if;
  if visit.checked_in_at=p_start and visit.checked_out_at is not distinct from p_end then return 'unchanged'; end if;
  update public.attendance set checked_in_at=p_start,checked_out_at=p_end
    where gym_id=p_gym and member_id=p_member and attendance_date=p_day;
  insert into studio_private.attendance_corrections(gym_id,member_id,attendance_date,actor_id,previous_in,previous_out,revised_in,revised_out,reason)
    values(p_gym,p_member,p_day,actor,visit.checked_in_at,visit.checked_out_at,p_start,p_end,btrim(p_reason));
  return 'corrected';
end $$;

create function studio_private.open_attendance_visits(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return jsonb_build_object('enabled',coalesce((select attendance_visits_enabled from public.gym_settings where gym_id=p_gym),false),
    'grace_days',coalesce((select attendance_grace_days from public.gym_settings where gym_id=p_gym),0),
    'rows',coalesce((select jsonb_agg(to_jsonb(s) order by s.checked_in_at,s.member_id) from (
      select a.member_id,a.attendance_date,a.checked_in_at,a.timezone,m.full_name,m.member_number
      from public.attendance a join public.members m on m.gym_id=a.gym_id and m.id=a.member_id
      where a.gym_id=p_gym and a.session_tracked and a.checked_out_at is null order by a.checked_in_at,a.member_id limit 21
    ) s),'[]'::jsonb));
end $$;
reset role;
revoke create on schema studio_private from studio_attendance_writer;
revoke studio_attendance_writer from current_user;

create function public.close_attendance_visit(p_gym uuid,p_member uuid,p_day date,p_expected_start timestamptz)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.close_attendance_visit($1,$2,$3,$4) $$;
create function public.correct_attendance_visit(p_gym uuid,p_member uuid,p_day date,p_expected_start timestamptz,p_expected_end timestamptz,
  p_start timestamptz,p_end timestamptz,p_reason text)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.correct_attendance_visit($1,$2,$3,$4,$5,$6,$7,$8) $$;
create function public.open_attendance_visits(p_gym uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.open_attendance_visits($1) $$;
revoke all on function public.close_attendance_visit(uuid,uuid,date,timestamptz),studio_private.close_attendance_visit(uuid,uuid,date,timestamptz),
  public.correct_attendance_visit(uuid,uuid,date,timestamptz,timestamptz,timestamptz,timestamptz,text),
  studio_private.correct_attendance_visit(uuid,uuid,date,timestamptz,timestamptz,timestamptz,timestamptz,text),
  public.open_attendance_visits(uuid),studio_private.open_attendance_visits(uuid) from public,anon,authenticated,service_role;
grant execute on function public.close_attendance_visit(uuid,uuid,date,timestamptz),studio_private.close_attendance_visit(uuid,uuid,date,timestamptz),
  public.correct_attendance_visit(uuid,uuid,date,timestamptz,timestamptz,timestamptz,timestamptz,text),
  studio_private.correct_attendance_visit(uuid,uuid,date,timestamptz,timestamptz,timestamptz,timestamptz,text),
  public.open_attendance_visits(uuid),studio_private.open_attendance_visits(uuid) to authenticated;
