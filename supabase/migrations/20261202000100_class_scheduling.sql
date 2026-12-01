-- Class sessions keep a snapshot of their catalogue defaults. A cancelled session keeps its bookings.
create table public.class_types (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text not null check (char_length(description)<=2000),
  duration_minutes integer not null check (duration_minutes between 5 and 240),
  capacity integer not null check (capacity between 1 and 100),
  trainer_id uuid not null,
  active boolean not null default true,
  revision integer not null default 1 check (revision>0),
  unique (gym_id,id),
  foreign key (gym_id,trainer_id) references public.gym_members(gym_id,user_id) on delete restrict
);
create unique index class_types_gym_name on public.class_types(gym_id,lower(btrim(title)));

create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  type_id uuid not null,
  trainer_id uuid not null,
  instructor text not null,
  title text not null,
  description text not null,
  timezone text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at>starts_at),
  capacity integer not null check (capacity between 1 and 100),
  revision integer not null default 1 check (revision>0),
  cancelled_at timestamptz,
  unique (gym_id,id),
  foreign key (gym_id,type_id) references public.class_types(gym_id,id) on delete restrict,
  foreign key (gym_id,trainer_id) references public.gym_members(gym_id,user_id) on delete restrict,
  constraint class_trainer_no_overlap exclude using gist
    (gym_id with =,trainer_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where (cancelled_at is null)
);
create index class_sessions_gym_time on public.class_sessions(gym_id,starts_at,id);
create index class_sessions_type on public.class_sessions(gym_id,type_id);
create index class_sessions_trainer on public.class_sessions(gym_id,trainer_id,starts_at);

create table public.class_bookings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  session_id uuid not null,
  member_id uuid not null,
  request_id uuid not null,
  booked_at timestamptz not null default clock_timestamp(),
  cancelled_at timestamptz check (cancelled_at>=booked_at),
  unique (gym_id,member_id,request_id),
  foreign key (gym_id,session_id) references public.class_sessions(gym_id,id) on delete restrict,
  foreign key (gym_id,member_id) references public.members(gym_id,id) on delete restrict
);
create unique index class_bookings_one_active on public.class_bookings(gym_id,session_id,member_id) where cancelled_at is null;
create index class_bookings_session on public.class_bookings(gym_id,session_id,booked_at);
create index class_bookings_member on public.class_bookings(gym_id,member_id,booked_at);

create role studio_class_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_class_operator to current_user with inherit false, set true;
grant usage on schema public,studio_private to studio_class_operator;
grant execute on function studio_private.request_user_id() to studio_class_operator;
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_class_operator;
revoke studio_tenant_policy_reader from current_user;

alter table public.class_types enable row level security;
alter table public.class_sessions enable row level security;
alter table public.class_bookings enable row level security;
revoke all on public.class_types,public.class_sessions,public.class_bookings from public,anon,authenticated,service_role;

grant select (id,gym_id,title,description,duration_minutes,capacity,trainer_id,active,revision),
  insert (gym_id,title,description,duration_minutes,capacity,trainer_id,active),
  update (title,description,duration_minutes,capacity,trainer_id,active,revision) on public.class_types to studio_class_operator;
grant select (id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity,revision,cancelled_at),
  insert (gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity),
  update (type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity,revision,cancelled_at)
  on public.class_sessions to studio_class_operator;
grant select (id,gym_id,session_id,member_id,request_id,booked_at,cancelled_at),
  insert (gym_id,session_id,member_id,request_id),update(cancelled_at) on public.class_bookings to studio_class_operator;
grant select (gym_id,timezone,opening_hours) on public.gym_settings to studio_class_operator;
grant select (gym_id,role,user_id,status) on public.gym_members to studio_class_operator;
grant select (id,full_name) on public.profiles to studio_class_operator;
grant select (gym_id,id,user_id,status,full_name,member_number) on public.members to studio_class_operator;
grant select (gym_id,member_id,starts_on,ends_before) on public.membership_assignments to studio_class_operator;
-- Share the durable tenant fence with workout and trainer lifecycle writes.
grant select (gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_class_operator;
create policy class_tenant_fence on studio_private.trainer_assignment_fences for all to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id)) with check (studio_private.has_active_gym_access(gym_id));
create policy class_settings_scope on public.gym_settings for select to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id));
create policy class_staff_scope on public.gym_members for select to studio_class_operator using
  (role='trainer' and (status='active' and studio_private.has_active_gym_access(gym_id)
    or studio_private.has_active_gym_access(gym_id,'gym_admin')));
create policy class_name_scope on public.profiles for select to studio_class_operator using
  (exists (select 1 from public.gym_members gm where gm.user_id=profiles.id and gm.role='trainer'));
create policy class_member_scope on public.members for select to studio_class_operator using (
  studio_private.has_active_gym_access(gym_id,'gym_admin') or
  (status='active' and user_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id,'member'))
  or (studio_private.has_active_gym_access(gym_id,'trainer') and exists (
    select 1 from public.class_bookings b join public.class_sessions s on (s.gym_id,s.id)=(b.gym_id,b.session_id)
    where (b.gym_id,b.member_id)=(members.gym_id,members.id) and s.trainer_id=(select studio_private.request_user_id()))));
create policy class_term_self on public.membership_assignments for select to studio_class_operator using (
  studio_private.has_active_gym_access(gym_id,'member') and exists (
    select 1 from public.members m where (m.gym_id,m.id)=(membership_assignments.gym_id,membership_assignments.member_id)
    and m.status='active' and m.user_id=(select studio_private.request_user_id())));
create policy class_types_read on public.class_types for select to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy class_types_create on public.class_types for insert to studio_class_operator
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy class_types_edit on public.class_types for update to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin')) with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy class_sessions_read on public.class_sessions for select to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id));
create policy class_sessions_create on public.class_sessions for insert to studio_class_operator
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy class_sessions_edit on public.class_sessions for update to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin') and cancelled_at is null and starts_at>statement_timestamp())
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
-- Member-facing functions return aggregate counts and own history only. No table SELECT is exposed to API roles.
create policy class_bookings_read on public.class_bookings for select to studio_class_operator
  using (studio_private.has_active_gym_access(gym_id));
create policy class_bookings_create on public.class_bookings for insert to studio_class_operator with check
  (studio_private.has_active_gym_access(gym_id,'member') and exists (
    select 1 from public.members m where (m.gym_id,m.id)=(class_bookings.gym_id,class_bookings.member_id)
    and m.status='active' and m.user_id=(select studio_private.request_user_id())));
create policy class_bookings_cancel on public.class_bookings for update to studio_class_operator using
  (cancelled_at is null and studio_private.has_active_gym_access(gym_id,'member') and exists (
    select 1 from public.members m where (m.gym_id,m.id)=(class_bookings.gym_id,class_bookings.member_id)
    and m.status='active' and m.user_id=(select studio_private.request_user_id())))
  with check (cancelled_at is not null and studio_private.has_active_gym_access(gym_id,'member'));

create function studio_private.class_lock(p_gym uuid) returns void
language sql volatile security invoker set search_path='' as $$
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
  on conflict (gym_id) do update set gym_id=excluded.gym_id
$$;

create function studio_private.save_class_type(p_gym uuid,p_id uuid,p_revision integer,p_title text,p_description text,
  p_minutes integer,p_capacity integer,p_trainer uuid,p_active boolean) returns text
language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  perform studio_private.class_lock(p_gym);
  if not exists (select 1 from public.gym_members where gym_id=p_gym and user_id=p_trainer and role='trainer' and status='active')
    then return 'trainer_unavailable'; end if;
  if p_id is null then
    insert into public.class_types(gym_id,title,description,duration_minutes,capacity,trainer_id,active)
    values(p_gym,btrim(p_title),btrim(p_description),p_minutes,p_capacity,p_trainer,p_active);
  else
    update public.class_types set title=btrim(p_title),description=btrim(p_description),duration_minutes=p_minutes,
      capacity=p_capacity,trainer_id=p_trainer,active=p_active,revision=revision+1
    where gym_id=p_gym and id=p_id and revision=p_revision;
    if not found then return 'stale'; end if;
  end if;
  return 'saved';
end
$$;

create function studio_private.save_class_session(p_gym uuid,p_id uuid,p_revision integer,p_type uuid,p_type_revision integer,
  p_local_start timestamp,p_weeks integer) returns text
language plpgsql volatile security definer set search_path='' as $$
declare class record; config record; previous record; coach text; local_start timestamp; local_end timestamp;
  start_at timestamptz; end_at timestamptz; hours jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_weeks is null or p_weeks not between 1 and 8 or (p_id is not null and p_weeks<>1)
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
    start_at:=local_start at time zone config.timezone;
    end_at:=local_end at time zone config.timezone;
    if start_at<=clock_timestamp() or (start_at at time zone config.timezone)<>local_start
      or (end_at at time zone config.timezone)<>local_end or end_at-start_at<>make_interval(mins=>class.duration_minutes)
      then raise exception using errcode='22007',message='Invalid class time'; end if;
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

create function studio_private.cancel_class_session(p_gym uuid,p_id uuid,p_revision integer) returns text
language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  perform studio_private.class_lock(p_gym);
  update public.class_sessions set cancelled_at=clock_timestamp(),revision=revision+1
  where gym_id=p_gym and id=p_id and revision=p_revision and cancelled_at is null and starts_at>clock_timestamp();
  return case when found then 'class_cancelled' else 'stale' end;
end
$$;

create function studio_private.change_class_booking(p_gym uuid,p_session uuid,p_revision integer,p_request uuid,p_cancel uuid) returns text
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
    update public.class_bookings set cancelled_at=greatest(clock_timestamp(),booked_at)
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

create function studio_private.class_board(p_gym uuid,p_view text,p_offset integer) returns jsonb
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
        case when customer_role then (select jsonb_build_object('id',b.id,'cancelled',b.cancelled_at is not null)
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

create function studio_private.class_roster(p_gym uuid,p_session uuid) returns jsonb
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
       'booked_at',b.booked_at,'status',case when b.cancelled_at is not null then 'Cancelled by member'
         when session.cancelled_at is not null then 'Class cancelled' else 'Booked' end)
       order by b.booked_at,b.id),'[]') from public.class_bookings b join public.members m
       on (m.gym_id,m.id)=(b.gym_id,b.member_id) where b.gym_id=p_gym and b.session_id=p_session));
end
$$;

grant create on schema studio_private to studio_class_operator;
revoke all on function studio_private.class_lock(uuid) from public,anon,authenticated,service_role;
alter function studio_private.class_lock(uuid) owner to studio_class_operator;
revoke all on function studio_private.save_class_type(uuid,uuid,integer,text,text,integer,integer,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function studio_private.save_class_type(uuid,uuid,integer,text,text,integer,integer,uuid,boolean) to authenticated;
alter function studio_private.save_class_type(uuid,uuid,integer,text,text,integer,integer,uuid,boolean) owner to studio_class_operator;
revoke all on function studio_private.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer) to authenticated;
alter function studio_private.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer) owner to studio_class_operator;
revoke all on function studio_private.cancel_class_session(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.cancel_class_session(uuid,uuid,integer) to authenticated;
alter function studio_private.cancel_class_session(uuid,uuid,integer) owner to studio_class_operator;
revoke all on function studio_private.change_class_booking(uuid,uuid,integer,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.change_class_booking(uuid,uuid,integer,uuid,uuid) to authenticated;
alter function studio_private.change_class_booking(uuid,uuid,integer,uuid,uuid) owner to studio_class_operator;
revoke all on function studio_private.class_board(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.class_board(uuid,text,integer) to authenticated;
alter function studio_private.class_board(uuid,text,integer) owner to studio_class_operator;
revoke all on function studio_private.class_roster(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.class_roster(uuid,uuid) to authenticated;
alter function studio_private.class_roster(uuid,uuid) owner to studio_class_operator;
revoke create on schema studio_private from studio_class_operator;
revoke studio_class_operator from current_user;

do $$ begin
  if not has_schema_privilege('studio_class_operator','studio_private','USAGE')
    or not has_schema_privilege('studio_class_operator','public','USAGE')
    or has_schema_privilege('studio_class_operator','studio_private','CREATE')
    or has_schema_privilege('studio_class_operator','public','CREATE')
    or not has_function_privilege('studio_class_operator','studio_private.request_user_id()','EXECUTE')
    or not has_function_privilege('studio_class_operator','studio_private.has_active_gym_access(uuid,text)','EXECUTE')
  then raise insufficient_privilege; end if;
end $$;

create function public.save_class_type(p_gym uuid,p_id uuid,p_revision integer,p_title text,p_description text,p_minutes integer,p_capacity integer,p_trainer uuid,p_active boolean) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.save_class_type($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;
revoke all on function public.save_class_type(uuid,uuid,integer,text,text,integer,integer,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_class_type(uuid,uuid,integer,text,text,integer,integer,uuid,boolean) to authenticated;

create function public.save_class_session(p_gym uuid,p_id uuid,p_revision integer,p_type uuid,p_type_revision integer,p_local_start timestamp,p_weeks integer) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.save_class_session($1,$2,$3,$4,$5,$6,$7)
$$;
revoke all on function public.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_class_session(uuid,uuid,integer,uuid,integer,timestamp,integer) to authenticated;

create function public.cancel_class_session(p_gym uuid,p_id uuid,p_revision integer) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.cancel_class_session($1,$2,$3)
$$;
revoke all on function public.cancel_class_session(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.cancel_class_session(uuid,uuid,integer) to authenticated;

create function public.change_class_booking(p_gym uuid,p_session uuid,p_revision integer,p_request uuid,p_cancel uuid) returns text
language sql volatile security invoker set search_path='' as $$
  select studio_private.change_class_booking($1,$2,$3,$4,$5)
$$;
revoke all on function public.change_class_booking(uuid,uuid,integer,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.change_class_booking(uuid,uuid,integer,uuid,uuid) to authenticated;

create function public.class_board(p_gym uuid,p_view text,p_offset integer) returns jsonb
language sql stable security invoker set search_path='' as $$
  select studio_private.class_board($1,$2,$3)
$$;
revoke all on function public.class_board(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.class_board(uuid,text,integer) to authenticated;

create function public.class_roster(p_gym uuid,p_session uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select studio_private.class_roster($1,$2)
$$;
revoke all on function public.class_roster(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.class_roster(uuid,uuid) to authenticated;
