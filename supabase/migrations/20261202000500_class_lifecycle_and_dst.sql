-- Store the reason alongside each cancellation and keep original reservations.
alter table public.class_bookings add column cancellation_reason text;
update public.class_bookings set cancellation_reason='member_request' where cancelled_at is not null;
alter table public.class_bookings add constraint class_booking_cancellation_reason check (
  (cancelled_at is null and cancellation_reason is null)
  or (cancelled_at is not null and cancellation_reason is not null
    and cancellation_reason in ('member_request','member_archived','membership_revoked','member_unlinked'))
);
create index class_bookings_active_member on public.class_bookings(gym_id,member_id,session_id)
  where cancelled_at is null;

create role studio_class_lifecycle_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_class_lifecycle_writer to current_user with inherit false,set true;
grant studio_class_operator to current_user with inherit true,set true;
grant usage on schema public,studio_private to studio_class_lifecycle_writer;

grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_class_lifecycle_writer;
create policy class_lifecycle_fence on studio_private.trainer_assignment_fences for all to studio_class_lifecycle_writer using (true) with check (true);
grant select(gym_id,id,user_id) on public.members to studio_class_lifecycle_writer;
grant select(gym_id,id,starts_at,cancelled_at) on public.class_sessions to studio_class_lifecycle_writer;
grant select(gym_id,member_id,session_id,booked_at,cancelled_at),update(cancelled_at,cancellation_reason)
  on public.class_bookings to studio_class_lifecycle_writer;
create policy class_lifecycle_members on public.members for select to studio_class_lifecycle_writer using (true);
create policy class_lifecycle_sessions on public.class_sessions for select to studio_class_lifecycle_writer using (true);
create policy class_lifecycle_bookings on public.class_bookings for select to studio_class_lifecycle_writer using (true);
create policy class_lifecycle_release on public.class_bookings for update to studio_class_lifecycle_writer
  using (cancelled_at is null) with check (cancelled_at is not null and cancellation_reason<>'member_request');
grant select(cancellation_reason),update(cancellation_reason) on public.class_bookings to studio_class_operator;

create function studio_private.release_ineligible_class_bookings()
returns trigger language plpgsql volatile security definer set search_path='' as $$
declare release_after timestamptz;
begin
  -- The same row lock is held through capacity checks, inserts and schedule edits.
  insert into studio_private.trainer_assignment_fences(gym_id) values(old.gym_id)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  release_after:=clock_timestamp();
  if tg_relid='public.members'::regclass then
    update public.class_bookings b set cancelled_at=greatest(release_after,b.booked_at),
      cancellation_reason=case when new.status<>'active' then 'member_archived' else 'member_unlinked' end
    from public.class_sessions s where (s.gym_id,s.id)=(b.gym_id,b.session_id)
      and b.gym_id=old.gym_id and b.member_id=old.id and b.cancelled_at is null
      and s.cancelled_at is null and s.starts_at>release_after;
  elsif tg_relid='public.gym_members'::regclass then
    update public.class_bookings b set cancelled_at=greatest(release_after,b.booked_at),cancellation_reason='membership_revoked'
    from public.class_sessions s, public.members m where (s.gym_id,s.id)=(b.gym_id,b.session_id)
      and (m.gym_id,m.id)=(b.gym_id,b.member_id) and m.user_id=old.user_id
      and b.gym_id=old.gym_id and b.cancelled_at is null and s.cancelled_at is null and s.starts_at>release_after;
  else
    raise insufficient_privilege;
  end if;
  return null;
end
$$;
revoke all on function studio_private.release_ineligible_class_bookings() from public,anon,authenticated,service_role;
create trigger class_bookings_release_ineligible_member after update of status,user_id on public.members
  for each row when (old.status='active' and (new.status<>'active' or old.user_id is distinct from new.user_id))
  execute function studio_private.release_ineligible_class_bookings();
create trigger class_bookings_release_ineligible_role after update of status,role on public.gym_members
  for each row when (old.status='active' and old.role='member' and (new.status<>'active' or new.role<>'member'))
  execute function studio_private.release_ineligible_class_bookings();
grant create on schema studio_private to studio_class_lifecycle_writer;
alter function studio_private.release_ineligible_class_bookings() owner to studio_class_lifecycle_writer;
revoke create on schema studio_private from studio_class_lifecycle_writer;
revoke studio_class_lifecycle_writer from current_user;

-- Migration recovery for future seats already held by ineligible records.
-- This runs under the DDL locks taken above, before application traffic can use the new rules.
update public.class_bookings b set cancelled_at=greatest(statement_timestamp(),b.booked_at),
  cancellation_reason=case when m.status<>'active' then 'member_archived'
    when m.user_id is null then 'member_unlinked' else 'membership_revoked' end
from public.class_sessions s, public.members m
left join public.gym_members gm on (gm.gym_id,gm.user_id)=(m.gym_id,m.user_id)
where (s.gym_id,s.id)=(b.gym_id,b.session_id) and (m.gym_id,m.id)=(b.gym_id,b.member_id)
  and b.cancelled_at is null and s.cancelled_at is null and s.starts_at>statement_timestamp()
  and (m.status<>'active' or gm.status is distinct from 'active' or gm.role is distinct from 'member');

-- Modern IANA offsets are whole minutes in the supported scheduling window.
-- Accept an instant only if PostgreSQL maps it back to the exact wall time.
create function studio_private.class_wall_instants(wall timestamp,zone text) returns timestamptz[]
language sql stable security invoker set search_path='' as $$
  select coalesce(array_agg(candidate order by candidate),'{}'::timestamptz[])
  from generate_series(-840,840) offset_minutes
  cross join lateral (select (wall at time zone 'UTC')+make_interval(mins=>offset_minutes) candidate) i
  where candidate at time zone zone=wall
$$;
revoke all on function studio_private.class_wall_instants(timestamp,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.class_wall_instants(timestamp,text) to studio_class_operator;


create function studio_private.save_class_session(p_gym uuid,p_id uuid,p_revision integer,p_type uuid,p_type_revision integer,
  p_local_start timestamp,p_weeks integer,p_occurrence text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare class record; config record; previous record; coach text; local_start timestamp; local_end timestamp;
  start_at timestamptz; end_at timestamptz; hours jsonb; start_options timestamptz[]; end_options timestamptz[];
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_weeks is null or p_weeks not between 1 and 8 or (p_id is not null and p_weeks<>1)
    or (p_occurrence is not null and p_occurrence not in ('earlier','later'))
    or p_local_start is null or not isfinite(p_local_start)
    or p_local_start not between timestamp '2000-01-01' and timestamp '9999-10-01'
    or date_trunc('minute',p_local_start)<>p_local_start then return 'invalid_time'; end if;
  perform studio_private.class_lock(p_gym);
  select timezone,opening_hours into config from public.gym_settings where gym_id=p_gym;
  if not found then return 'settings_required'; end if;
  select title,description,duration_minutes,capacity,trainer_id into class from public.class_types
    where gym_id=p_gym and id=p_type and revision=p_type_revision and active;
  if not found then return 'stale_type'; end if;
  select coalesce(nullif(btrim(p.full_name),''),'Studio instructor') into coach
    from public.gym_members gm left join public.profiles p on p.id=gm.user_id
    where gm.gym_id=p_gym and gm.user_id=class.trainer_id and gm.role='trainer' and gm.status='active';
  if not found then return 'trainer_unavailable'; end if;
  if p_id is not null then
    select id,starts_at into previous from public.class_sessions
      where gym_id=p_gym and id=p_id and revision=p_revision and cancelled_at is null;
    if not found or previous.starts_at<=clock_timestamp() then return 'stale'; end if;
    if exists(select 1 from public.class_bookings where gym_id=p_gym and session_id=p_id)
      then return 'has_history'; end if;
  end if;
  -- An exception in any occurrence rolls back every occurrence of the submitted series.
  for occurrence in 0..p_weeks-1 loop
    local_start:=p_local_start+make_interval(days=>7*occurrence);
    local_end:=local_start+make_interval(mins=>class.duration_minutes);
    start_options:=studio_private.class_wall_instants(local_start,config.timezone);
    end_options:=studio_private.class_wall_instants(local_end,config.timezone);
    if cardinality(start_options)=0 or cardinality(end_options)=0
      then raise exception using errcode='22007',message='Local time does not exist'; end if;
    if p_occurrence is null and (cardinality(start_options)>1 or cardinality(end_options)>1)
      then raise exception using errcode='P1301',message='Choose the earlier or later occurrence'; end if;
    start_at:=start_options[case when p_occurrence='later' then cardinality(start_options) else 1 end];
    end_at:=end_options[case when p_occurrence='later' then cardinality(end_options) else 1 end];
    if start_at<=clock_timestamp() or end_at-start_at<>make_interval(mins=>class.duration_minutes)
      then raise exception using errcode='22007',message='Invalid class time or offset transition'; end if;
    hours:=config.opening_hours->(extract(isodow from local_start)::int-1);
    if hours='null'::jsonb or local_start::date<>local_end::date or local_start::time<(hours->>0)::time
      or local_end::time>(hours->>1)::time
      then raise exception using errcode='22008',message='Outside gym opening hours'; end if;
    if p_id is null then
      insert into public.class_sessions(gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
      values(p_gym,p_type,class.trainer_id,coach,class.title,class.description,config.timezone,start_at,end_at,class.capacity);
    else
      update public.class_sessions set type_id=p_type,trainer_id=class.trainer_id,instructor=coach,title=class.title,
        description=class.description,timezone=config.timezone,starts_at=start_at,ends_at=end_at,capacity=class.capacity,revision=revision+1
      where gym_id=p_gym and id=p_id and revision=p_revision and starts_at>clock_timestamp();
      if not found then return 'stale'; end if;
    end if;
  end loop;
  return 'saved';
end
$$;

create or replace function studio_private.change_class_booking(p_gym uuid,p_session uuid,p_revision integer,p_request uuid,p_cancel uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare customer uuid; occurrence record; prior uuid; old_booking_session uuid;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  perform studio_private.class_lock(p_gym);
  select id into customer from public.members where gym_id=p_gym and status='active'
    and user_id=(select studio_private.request_user_id());
  if not found then return 'no_member'; end if;
  select starts_at,timezone,capacity,cancelled_at,revision,trainer_id into occurrence from public.class_sessions where gym_id=p_gym and id=p_session;
  if not found or occurrence.cancelled_at is not null or occurrence.starts_at<=clock_timestamp()
    then return 'closed'; end if;
  if p_cancel is not null then
    update public.class_bookings set cancelled_at=greatest(clock_timestamp(),booked_at),cancellation_reason='member_request'
    where gym_id=p_gym and session_id=p_session and member_id=customer and id=p_cancel and cancelled_at is null;
    return case when found then 'booking_cancelled' else 'stale' end;
  end if;
  if p_request is null or p_revision is distinct from occurrence.revision then return 'stale'; end if;
  select session_id into old_booking_session from public.class_bookings where gym_id=p_gym and member_id=customer and request_id=p_request;
  if found then return case when old_booking_session=p_session then 'unchanged' else 'stale' end; end if;
  select id into prior from public.class_bookings where gym_id=p_gym and session_id=p_session and member_id=customer and cancelled_at is null;
  if found then return 'already_booked'; end if;
  if not exists(select 1 from public.gym_members where gym_id=p_gym and user_id=occurrence.trainer_id and role='trainer' and status='active')
    then return 'trainer_unavailable'; end if;
  if not exists(select 1 from public.membership_assignments
    where gym_id=p_gym and member_id=customer
      and starts_on<=(occurrence.starts_at at time zone occurrence.timezone)::date
      and ends_before>(occurrence.starts_at at time zone occurrence.timezone)::date) then return 'not_eligible'; end if;
  if (select count(*) from public.class_bookings where gym_id=p_gym and session_id=p_session and cancelled_at is null)>=occurrence.capacity
    then return 'full'; end if;
  insert into public.class_bookings(gym_id,session_id,member_id,request_id) values(p_gym,p_session,customer,p_request);
  return 'booked';
end
$$;

create or replace function studio_private.class_board(p_gym uuid,p_view text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin');
  trainer boolean:=studio_private.has_active_gym_access(p_gym,'trainer');
  customer_role boolean:=studio_private.has_active_gym_access(p_gym,'member'); actor uuid:=studio_private.request_user_id();
  customer uuid;
begin
  if not (admin or trainer or customer_role) then raise insufficient_privilege; end if;
  if customer_role then select id into customer from public.members where gym_id=p_gym and user_id=actor and status='active'; end if;
  return jsonb_build_object(
    'timezone',(select timezone from public.gym_settings where gym_id=p_gym),
    'linked',not customer_role or customer is not null,
    'types',case when admin then (select coalesce(jsonb_agg(to_jsonb(c) order by c.title,c.id),'[]')
      from public.class_types c where c.gym_id=p_gym) else '[]'::jsonb end,
    'sessions',(select coalesce(jsonb_agg(to_jsonb(row)),'[]') from (
      select s.id,s.type_id,s.title,s.description,s.instructor,s.timezone,s.starts_at,s.ends_at,s.capacity,s.revision,s.cancelled_at,
        case when s.cancelled_at is not null then 'Cancelled' when s.ends_at<=statement_timestamp() then 'Completed'
          when s.starts_at<=statement_timestamp() then 'In progress' else 'Scheduled' end as status,
        exists(select 1 from public.gym_members gm where (gm.gym_id,gm.user_id)=(s.gym_id,s.trainer_id)
          and gm.role='trainer' and gm.status='active') as instructor_available,
        admin and not exists(select 1 from public.class_bookings b where (b.gym_id,b.session_id)=(s.gym_id,s.id)) as editable,
        to_char(s.starts_at at time zone s.timezone,'YYYY-MM-DD"T"HH24:MI') as local_start,
        (select count(*)::int from public.class_bookings b where (b.gym_id,b.session_id)=(s.gym_id,s.id) and b.cancelled_at is null) as booked,
        case when customer_role then (select jsonb_build_object('id',b.id,'cancelled',b.cancelled_at is not null,'reason',b.cancellation_reason)
          from public.class_bookings b where (b.gym_id,b.session_id,b.member_id)=(s.gym_id,s.id,customer)
          order by (b.cancelled_at is null) desc,b.booked_at desc,b.id limit 1) end as own_booking,
        customer_role and exists(select 1 from public.membership_assignments a where (a.gym_id,a.member_id)=(s.gym_id,customer)
          and a.starts_on<=(s.starts_at at time zone s.timezone)::date and a.ends_before>(s.starts_at at time zone s.timezone)::date) as eligible
      from public.class_sessions s
      where s.gym_id=p_gym and (not trainer or s.trainer_id=actor)
        and case
          when p_view='mine' and customer_role then exists(select 1 from public.class_bookings b
            where (b.gym_id,b.session_id,b.member_id)=(s.gym_id,s.id,customer))
          when p_view='history' and not customer_role then s.cancelled_at is not null or s.ends_at<=statement_timestamp()
          else s.cancelled_at is null and (case when customer_role then s.starts_at else s.ends_at end)>statement_timestamp()
        end
      order by case when p_view in ('history','mine') then s.starts_at end desc,
        case when p_view not in ('history','mine') then s.starts_at end,s.id
      limit 13 offset greatest(0,least(coalesce(p_offset,0),1200))) row));
end
$$;

create or replace function studio_private.class_roster(p_gym uuid,p_session uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare session record;
begin
  select id,title,instructor,starts_at,timezone,cancelled_at,trainer_id into session from public.class_sessions
    where gym_id=p_gym and id=p_session;
  if not found or not (studio_private.has_active_gym_access(p_gym,'gym_admin') or
    (studio_private.has_active_gym_access(p_gym,'trainer') and session.trainer_id=studio_private.request_user_id()))
    then raise insufficient_privilege; end if;
  return jsonb_build_object('title',session.title,'instructor',session.instructor,'starts_at',session.starts_at,
    'timezone',session.timezone,'cancelled',session.cancelled_at is not null,'bookings',
    (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',m.full_name,'number',m.member_number,
       'booked_at',b.booked_at,'status',case b.cancellation_reason when 'member_request' then 'Cancelled by member'
         when 'member_archived' then 'Member archived' when 'membership_revoked' then 'Membership access removed'
         when 'member_unlinked' then 'Member account unlinked' else case
         when session.cancelled_at is not null then 'Class cancelled' else 'Booked' end end)
       order by b.booked_at,b.id),'[]') from public.class_bookings b join public.members m
       on (m.gym_id,m.id)=(b.gym_id,b.member_id) where b.gym_id=p_gym and b.session_id=p_session));
end
$$;

grant create on schema studio_private to studio_class_operator;
revoke all on function studio_private.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer,text) to authenticated;
alter function studio_private.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer,text) owner to studio_class_operator;
revoke create on schema studio_private from studio_class_operator;

-- Older callers are still validated and cannot silently select an ambiguous occurrence.
create or replace function studio_private.save_class_session(p_gym uuid,p_id uuid,p_revision integer,p_type uuid,p_type_revision integer,
  p_local_start timestamp,p_weeks integer) returns text language sql volatile security invoker set search_path='' as $$
  select studio_private.save_class_session($1,$2,$3,$4,$5,$6,$7,null::text)
$$;
revoke studio_class_operator from current_user;

create function public.save_class_session(p_gym uuid,p_id uuid,p_revision integer,p_type uuid,p_type_revision integer,
  p_local_start timestamp,p_weeks integer,p_occurrence text) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.save_class_session($1,$2,$3,$4,$5,$6,$7,$8)
$$;
revoke all on function public.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer,text) to authenticated;
