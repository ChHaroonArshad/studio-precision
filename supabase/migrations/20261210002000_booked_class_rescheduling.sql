create table studio_private.class_schedule_audit (
  gym_id uuid not null,
  session_id uuid not null,
  revision integer not null check (revision > 1),
  actor_id uuid not null,
  previous_start timestamptz not null,
  previous_end timestamptz not null,
  previous_timezone text not null,
  revised_start timestamptz not null,
  revised_end timestamptz not null,
  revised_timezone text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (gym_id, session_id, revision),
  foreign key (gym_id, session_id) references public.class_sessions(gym_id, id) on delete restrict,
  check (previous_end > previous_start and revised_end > revised_start and previous_start <> revised_start)
);
alter table studio_private.class_schedule_audit enable row level security;
revoke all on studio_private.class_schedule_audit from public, anon, authenticated, service_role;
grant insert (gym_id, session_id, revision, actor_id, previous_start, previous_end, previous_timezone,
  revised_start, revised_end, revised_timezone) on studio_private.class_schedule_audit to studio_class_operator;
create policy class_schedule_audit_append on studio_private.class_schedule_audit for insert to studio_class_operator
  with check (actor_id = (select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id, 'gym_admin'));

-- Reuse the waitlist's eligibility under its restricted reader. The class operator has no tenant-wide term reads.
grant studio_class_waitlist_owner to current_user with inherit false, set true;
grant create on schema studio_private to studio_class_waitlist_owner;
set role studio_class_waitlist_owner;
create function studio_private.booked_class_members_eligible(p_gym uuid, p_session uuid, p_day date) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym, 'gym_admin') then raise insufficient_privilege; end if;
  return not exists (select from public.class_bookings b left join public.members m on (m.gym_id,m.id)=(b.gym_id,b.member_id)
    where (b.gym_id,b.session_id)=(p_gym,p_session) and b.cancelled_at is null
      and not studio_private.waitlist_eligible(p_gym,b.member_id,m.user_id,p_day));
end $$;
revoke all on function studio_private.booked_class_members_eligible(uuid,uuid,date) from public,anon,authenticated,service_role;
grant execute on function studio_private.booked_class_members_eligible(uuid,uuid,date) to studio_class_operator;
reset role;
revoke create on schema studio_private from studio_class_waitlist_owner;
revoke studio_class_waitlist_owner from current_user;
grant studio_class_operator to current_user with inherit false, set true;
grant create on schema studio_private to studio_class_operator;
set role studio_class_operator;

create function studio_private.reschedule_booked_class(p_gym uuid, p_session uuid, p_revision integer,
  p_local_start timestamp, p_occurrence text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare
  prior record; config record; duration interval; local_end timestamp; start_options timestamptz[]; end_options timestamptz[];
  starts timestamptz; ends timestamptz; hours jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym, 'gym_admin') then raise insufficient_privilege; end if;
  if p_local_start is null or p_local_start not between timestamp '2000-01-01' and timestamp '9999-10-01'
    or date_trunc('minute', p_local_start) <> p_local_start
    or (p_occurrence is not null and p_occurrence not in ('earlier', 'later')) then return 'invalid_time'; end if;

  -- Bookings, waitlist promotions, availability and cancellation all acquire this tenant fence.
  perform studio_private.class_lock(p_gym);
  if not studio_private.has_active_gym_access(p_gym, 'gym_admin') then raise insufficient_privilege; end if;
  select starts_at, ends_at, timezone, trainer_id into prior from public.class_sessions
    where (gym_id, id, revision) = (p_gym, p_session, p_revision) and cancelled_at is null and starts_at > clock_timestamp();
  if not found then return 'stale'; end if;
  if not exists (select from public.gym_members where (gym_id,user_id)=(p_gym,prior.trainer_id) and role='trainer' and status='active')
    then return 'trainer_unavailable'; end if;
  select timezone, opening_hours into config from public.gym_settings where gym_id=p_gym;
  if not found then return 'settings_required'; end if;

  duration := prior.ends_at - prior.starts_at;
  local_end := p_local_start + duration;
  start_options := studio_private.class_wall_instants(p_local_start, config.timezone);
  end_options := studio_private.class_wall_instants(local_end, config.timezone);
  if cardinality(start_options)=0 or cardinality(end_options)=0 then return 'invalid_time'; end if;
  if p_occurrence is null and (cardinality(start_options)>1 or cardinality(end_options)>1)
    then return 'ambiguous_time'; end if;
  starts := start_options[case when p_occurrence='later' then cardinality(start_options) else 1 end];
  ends := end_options[case when p_occurrence='later' then cardinality(end_options) else 1 end];
  if starts<=clock_timestamp() or ends-starts<>duration then return 'invalid_time'; end if;
  hours := config.opening_hours->(extract(isodow from p_local_start)::integer-1);
  if hours='null'::jsonb or p_local_start::date<>local_end::date or p_local_start::time<(hours->>0)::time
    or local_end::time>(hours->>1)::time then return 'outside_hours'; end if;
  if starts=prior.starts_at then return 'schedule_unchanged'; end if;

  -- Reject a move that would require taking a confirmed reservation away from a member.
  if not studio_private.booked_class_members_eligible(p_gym,p_session,p_local_start::date)
    then return 'booked_member_ineligible'; end if;
  if exists (select from public.class_bookings b join public.class_bookings other
      on (other.gym_id,other.member_id)=(b.gym_id,b.member_id) and other.session_id<>b.session_id and other.cancelled_at is null
    join public.class_sessions s on (s.gym_id,s.id)=(other.gym_id,other.session_id)
    where (b.gym_id,b.session_id)=(p_gym,p_session) and b.cancelled_at is null and s.cancelled_at is null
      and tstzrange(s.starts_at,s.ends_at,'[)') && tstzrange(starts,ends,'[)'))
    then return 'booked_member_conflict'; end if;

  -- Only the schedule changes. Existing booking IDs, class snapshot, capacity and history are retained.
  update public.class_sessions set starts_at=starts, ends_at=ends, timezone=config.timezone, revision=p_revision+1
    where (gym_id,id,revision)=(p_gym,p_session,p_revision) and starts_at>clock_timestamp();
  if not found then return 'stale'; end if;
  insert into studio_private.class_schedule_audit (gym_id,session_id,revision,actor_id,
    previous_start,previous_end,previous_timezone,revised_start,revised_end,revised_timezone)
    values (p_gym,p_session,p_revision+1,studio_private.request_user_id(),
      prior.starts_at,prior.ends_at,prior.timezone,starts,ends,config.timezone);
  return 'rescheduled';
end $$;

reset role;
revoke create on schema studio_private from studio_class_operator;
revoke studio_class_operator from current_user;

create function public.reschedule_booked_class(p_gym uuid, p_session uuid, p_revision integer,
  p_local_start timestamp, p_occurrence text) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.reschedule_booked_class($1,$2,$3,$4,$5)
$$;
revoke all on function public.reschedule_booked_class(uuid,uuid,integer,timestamp,text),
  studio_private.reschedule_booked_class(uuid,uuid,integer,timestamp,text) from public,anon,authenticated,service_role;
grant execute on function public.reschedule_booked_class(uuid,uuid,integer,timestamp,text),
  studio_private.reschedule_booked_class(uuid,uuid,integer,timestamp,text) to authenticated;
