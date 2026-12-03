-- Offers hold capacity without writing a booking. Only explicit acceptance creates a reservation.
create table studio_private.class_waitlist (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  session_id uuid not null,
  member_id uuid not null,
  user_id uuid not null,
  revision integer not null check(revision>0),
  request_id uuid not null,
  ordinal bigint generated always as identity unique,
  joined_at timestamptz not null default clock_timestamp(),
  offered_at timestamptz,
  deadline timestamptz,
  finished_at timestamptz,
  state text not null default 'waiting' check(state in ('waiting','offered','accepted','left','expired','ineligible','class_changed')),
  unique(gym_id,member_id,user_id,request_id),
  foreign key(gym_id,session_id) references public.class_sessions(gym_id,id),
  foreign key(gym_id,member_id) references public.members(gym_id,id),
  foreign key(gym_id,user_id) references public.gym_members(gym_id,user_id),
  check((offered_at is null)=(deadline is null)),
  check(deadline is null or offered_at<deadline),
  check(state<>'offered' or deadline is not null),
  check((state in ('waiting','offered'))=(finished_at is null))
);
create unique index class_waitlist_one_active on studio_private.class_waitlist(gym_id,session_id,member_id)
  where state in ('waiting','offered');
create index class_waitlist_fifo on studio_private.class_waitlist(gym_id,session_id,ordinal) where state='waiting';
create index class_waitlist_expiry on studio_private.class_waitlist(deadline,gym_id,session_id) where state='offered';
alter table studio_private.class_waitlist enable row level security;
revoke all on studio_private.class_waitlist from public,anon,authenticated,service_role;

create role studio_class_waitlist_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_class_waitlist_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_class_waitlist_owner to current_user with inherit false,set true;
grant studio_class_operator to current_user with inherit true,set true;
grant usage on schema studio_private,public to studio_class_waitlist_owner;
grant usage on schema studio_private to studio_class_waitlist_worker;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_class_waitlist_owner;
revoke studio_tenant_policy_reader from current_user;

grant select,insert on studio_private.class_waitlist to studio_class_waitlist_owner;
grant update(state,offered_at,deadline,finished_at) on studio_private.class_waitlist to studio_class_waitlist_owner;
create policy waitlist_owner on studio_private.class_waitlist to studio_class_waitlist_owner using(true) with check(true);
grant select(id,status) on public.gyms to studio_class_waitlist_owner;
grant select(gym_id,id,user_id,status,full_name,member_number) on public.members to studio_class_waitlist_owner;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_class_waitlist_owner;
grant select(gym_id,id,starts_at,timezone,capacity,cancelled_at,revision,trainer_id) on public.class_sessions to studio_class_waitlist_owner;
grant select(gym_id,session_id,member_id,id,request_id,cancelled_at),insert(gym_id,session_id,member_id,request_id)
  on public.class_bookings to studio_class_waitlist_owner;
grant select(gym_id,member_id,starts_on,ends_before) on public.membership_assignments to studio_class_waitlist_owner;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_class_waitlist_owner;
create policy waitlist_gym on public.gyms for select to studio_class_waitlist_owner using(true);
create policy waitlist_people on public.members for select to studio_class_waitlist_owner using(true);
create policy waitlist_roles on public.gym_members for select to studio_class_waitlist_owner using(true);
create policy waitlist_sessions on public.class_sessions for select to studio_class_waitlist_owner using(true);
create policy waitlist_bookings_read on public.class_bookings for select to studio_class_waitlist_owner using(true);
create policy waitlist_terms on public.membership_assignments for select to studio_class_waitlist_owner using(true);
create policy waitlist_fence on studio_private.trainer_assignment_fences to studio_class_waitlist_owner using(true) with check(true);
create policy waitlist_bookings_accept on public.class_bookings for insert to studio_class_waitlist_owner
  with check (studio_private.has_active_gym_access(gym_id,'member') and exists(select from studio_private.class_waitlist w
    where (w.gym_id,w.session_id,w.member_id)=(class_bookings.gym_id,class_bookings.session_id,class_bookings.member_id)
      and w.user_id=studio_private.request_user_id() and w.state='accepted'));

alter table studio_private.communication_events drop constraint communication_events_kind_check;
alter table studio_private.communication_events add constraint communication_events_kind_check check(kind in (
  'membership_expiring','membership_expired','workout_assigned','booking_confirmed',
  'class_cancelled','class_rescheduled','class_reminder','payment_recorded','payment_settled','payment_reversed',
  'billing_due','trainer_assigned','trainer_ended','class_waitlist_offer'
));
grant select(gym_id,recipient,enabled,channel,category) on studio_private.communication_preferences to studio_class_waitlist_owner;
grant insert(gym_id,recipient,recipient_role,kind,source_id,occurrence,member_id,source_time,expires_at,visible),
  select(gym_id,recipient,kind,source_id,occurrence)
  on studio_private.communication_events to studio_class_waitlist_owner;
create policy class_waitlist_in_app_preferences on studio_private.communication_preferences for select to studio_class_waitlist_owner
  using(channel='in_app' and category='service');
create policy class_waitlist_offer_notice on studio_private.communication_events for insert to studio_class_waitlist_owner
  with check(kind='class_waitlist_offer' and recipient_role='member' and member_id is not null);
create policy class_waitlist_notice_scope on studio_private.communication_events for select to studio_class_waitlist_owner
  using(kind='class_waitlist_offer');

create function studio_private.waitlist_lock(gym uuid) returns void
language sql volatile set search_path='' as $$
  insert into studio_private.trainer_assignment_fences(gym_id) values(gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id
$$;

create function studio_private.waitlist_eligible(p_gym uuid,p_member uuid,p_user uuid,p_day date)
returns boolean language sql stable set search_path='' as $$
  select exists(select from public.members m join public.gym_members gm
    on (gm.gym_id,gm.user_id)=(m.gym_id,m.user_id)
    where (m.gym_id,m.id,m.user_id)=(p_gym,p_member,p_user) and m.status='active' and gm.status='active' and gm.role='member')
    and exists(select from public.membership_assignments a where (a.gym_id,a.member_id)=(p_gym,p_member)
      and a.starts_on<=p_day and a.ends_before>p_day)
$$;

create function studio_private.waitlist_advance(p_gym uuid,p_session uuid) returns int
language plpgsql volatile security definer set search_path='' as $$
declare occurrence record; moment timestamptz; day date; seats integer; promoted integer; deadline_at timestamptz;
begin
  perform studio_private.waitlist_lock(p_gym);
  moment:=clock_timestamp();
  select s.starts_at,s.timezone,s.capacity,s.cancelled_at,s.revision,s.trainer_id into occurrence
  from public.class_sessions s where (s.gym_id,s.id)=(p_gym,p_session);
  if not found then return 0; end if;
  if occurrence.cancelled_at is not null or occurrence.starts_at<=moment
    or not exists(select from public.gyms where (id,status)=(p_gym,'active'))
    or not exists(select from public.gym_members gm where (gm.gym_id,gm.user_id,gm.role,gm.status)=(p_gym,occurrence.trainer_id,'trainer','active')) then
    update studio_private.class_waitlist w set state='class_changed',finished_at=moment
      where (w.gym_id,w.session_id)=(p_gym,p_session) and w.state in ('waiting','offered');
    return 0;
  end if;
  day:=(occurrence.starts_at at time zone occurrence.timezone)::date;
  update studio_private.class_waitlist w
    set state=case when w.revision<>occurrence.revision then 'class_changed'
      when w.deadline<=moment then 'expired' else 'ineligible' end,finished_at=moment
    where (w.gym_id,w.session_id)=(p_gym,p_session) and w.state in ('waiting','offered')
      and (w.revision<>occurrence.revision or w.deadline<=moment
        or not studio_private.waitlist_eligible(p_gym,w.member_id,w.user_id,day)
        or exists(select from public.class_bookings b where (b.gym_id,b.session_id,b.member_id)=(p_gym,p_session,w.member_id)
          and b.cancelled_at is null));

  select occurrence.capacity
    -(select count(*) from public.class_bookings b where (b.gym_id,b.session_id)=(p_gym,p_session) and b.cancelled_at is null)
    -(select count(*) from studio_private.class_waitlist w where (w.gym_id,w.session_id,w.state)=(p_gym,p_session,'offered'))
    into seats;
  if seats<=0 then return 0; end if;
  deadline_at:=least(moment+interval '15 minutes',occurrence.starts_at);
  with chosen as (
    select w.id from studio_private.class_waitlist w where (w.gym_id,w.session_id,w.state)=(p_gym,p_session,'waiting')
    order by w.ordinal limit seats
  ), offered as (
    update studio_private.class_waitlist w set state='offered',offered_at=moment,deadline=deadline_at
      from chosen c where w.id=c.id returning w.id,w.user_id,w.member_id
  ), notices as (
    insert into studio_private.communication_events
      (gym_id,recipient,recipient_role,kind,source_id,occurrence,member_id,source_time,expires_at,visible)
    select p_gym,o.user_id,'member','class_waitlist_offer',o.id,'offer',o.member_id,occurrence.starts_at,deadline_at,
      coalesce((select p.enabled from studio_private.communication_preferences p
        where (p.gym_id,p.recipient,p.channel,p.category)=(p_gym,o.user_id,'in_app','service')),true)
    from offered o on conflict do nothing returning 1
  )
  select count(*) into promoted from offered;
  return promoted;
end $$;

create function studio_private.waitlist_action(p_gym uuid,p_session uuid,p_revision integer,p_entry uuid,p_request uuid,p_action text)
returns text language plpgsql volatile security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); customer uuid; occurrence record;
  selected studio_private.class_waitlist%rowtype; moment timestamptz; reserved integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  if p_session is null or p_revision is null or p_request is null or
    p_action is null or p_action not in ('join','leave','accept') then raise invalid_parameter_value; end if;
  perform studio_private.waitlist_lock(p_gym);
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  select m.id into customer from public.members m where m.gym_id=p_gym and m.user_id=caller and m.status='active';
  if not found then return 'no_member'; end if;
  perform studio_private.waitlist_advance(p_gym,p_session);
  moment:=clock_timestamp();
  select s.starts_at,s.timezone,s.capacity,s.cancelled_at,s.revision,s.trainer_id into occurrence
    from public.class_sessions s where (s.gym_id,s.id)=(p_gym,p_session);
  if not found or occurrence.cancelled_at is not null or occurrence.starts_at<=moment then return 'closed'; end if;
  if occurrence.revision<>p_revision then return 'stale'; end if;

  if p_action='join' then
    select w.* into selected from studio_private.class_waitlist w
      where (w.gym_id,w.member_id,w.user_id,w.request_id)=(p_gym,customer,caller,p_request);
    if found then return case when selected.session_id=p_session then selected.state else 'stale' end; end if;
    if exists(select from public.class_bookings b where (b.gym_id,b.session_id,b.member_id)=(p_gym,p_session,customer)
      and b.cancelled_at is null) then return 'already_booked'; end if;
    select w.* into selected from studio_private.class_waitlist w
      where (w.gym_id,w.session_id,w.member_id,w.user_id)=(p_gym,p_session,customer,caller) and w.state in ('waiting','offered');
    if found then return selected.state; end if;
    if not exists(select from public.gym_members gm where (gm.gym_id,gm.user_id,gm.role,gm.status)=(p_gym,occurrence.trainer_id,'trainer','active'))
      then return 'trainer_unavailable'; end if;
    if not studio_private.waitlist_eligible(p_gym,customer,caller,(occurrence.starts_at at time zone occurrence.timezone)::date)
      then return 'not_eligible'; end if;
    select (select count(*) from public.class_bookings b where (b.gym_id,b.session_id)=(p_gym,p_session) and b.cancelled_at is null)
      +(select count(*) from studio_private.class_waitlist w where (w.gym_id,w.session_id,w.state)=(p_gym,p_session,'offered')) into reserved;
    if reserved<occurrence.capacity then return 'seat_available'; end if;
    insert into studio_private.class_waitlist(gym_id,session_id,member_id,user_id,revision,request_id)
      values(p_gym,p_session,customer,caller,p_revision,p_request);
    return 'waiting';
  end if;

  select w.* into selected from studio_private.class_waitlist w
    where (w.gym_id,w.session_id,w.member_id,w.user_id,w.id)=(p_gym,p_session,customer,caller,p_entry);
  if not found then return 'stale'; end if;
  if p_action='leave' then
    if selected.state not in ('waiting','offered') then return selected.state; end if;
    update studio_private.class_waitlist set state='left',finished_at=moment where id=selected.id;
    perform studio_private.waitlist_advance(p_gym,p_session);
    return 'left';
  end if;

  if selected.state='accepted' and exists(select from public.class_bookings b
    where (b.gym_id,b.session_id,b.member_id,b.request_id)=(p_gym,p_session,customer,p_request))
    then return 'booked'; end if;
  if selected.state<>'offered' then return selected.state; end if;
  if selected.deadline<=clock_timestamp() then
    perform studio_private.waitlist_advance(p_gym,p_session);
    return 'expired';
  end if;
  if exists(select from public.class_bookings b where (b.gym_id,b.member_id,b.request_id)=(p_gym,customer,p_request))
    then return 'stale'; end if;
  update studio_private.class_waitlist set state='accepted',finished_at=moment where id=selected.id;
  insert into public.class_bookings(gym_id,session_id,member_id,request_id) values(p_gym,p_session,customer,p_request);
  return 'booked';
end $$;

create function studio_private.waitlist_reserved(p_gym uuid,p_session uuid,p_member uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('holds',(select count(*) from studio_private.class_waitlist w
    where (w.gym_id,w.session_id,w.state)=(p_gym,p_session,'offered') and w.deadline>clock_timestamp()),
    'mine',(select w.state from studio_private.class_waitlist w where
      (w.gym_id,w.session_id,w.member_id,w.user_id)=(p_gym,p_session,p_member,studio_private.request_user_id())
      and w.state in ('waiting','offered')))
$$;

create function studio_private.waitlist_summary(p_gym uuid,p_session uuid,p_roster boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); admin boolean; trainer boolean; member_role boolean; session record; mine jsonb;
begin
  admin:=studio_private.has_active_gym_access(p_gym,'gym_admin');
  trainer:=studio_private.has_active_gym_access(p_gym,'trainer');
  member_role:=studio_private.has_active_gym_access(p_gym,'member');
  if not (admin or trainer or member_role) then raise insufficient_privilege; end if;
  select s.trainer_id,s.revision into session from public.class_sessions s where (s.gym_id,s.id)=(p_gym,p_session);
  if not found or (trainer and session.trainer_id<>caller) then return null; end if;
  if member_role then
    select jsonb_build_object('id',w.id,'state',case when w.state='offered' and w.deadline<=statement_timestamp()
      then 'expired' else w.state end,'deadline',w.deadline,
      'position',case when w.state='waiting' then (select 1+count(*) from studio_private.class_waitlist others
        where (others.gym_id,others.session_id,others.state)=(p_gym,p_session,'waiting') and others.ordinal<w.ordinal) end)
    into mine from studio_private.class_waitlist w join public.members m on (m.gym_id,m.id)=(w.gym_id,w.member_id)
    where (w.gym_id,w.session_id,w.user_id,m.user_id,m.status)=(p_gym,p_session,caller,caller,'active')
    order by w.ordinal desc limit 1;
  end if;
  return jsonb_build_object('mine',mine,
    'waiting',(select count(*) from studio_private.class_waitlist w
      where (w.gym_id,w.session_id,w.state,w.revision)=(p_gym,p_session,'waiting',session.revision)),
    'held',(select count(*) from studio_private.class_waitlist w
      where (w.gym_id,w.session_id,w.state,w.revision)=(p_gym,p_session,'offered',session.revision) and w.deadline>statement_timestamp()),
    'roster',case when admin and p_roster then (select coalesce(jsonb_agg(to_jsonb(l) order by l.joined_at,l.id),'[]') from (
      select w.id,w.state,w.joined_at,w.deadline,m.full_name,m.member_number
      from studio_private.class_waitlist w join public.members m on (m.gym_id,m.id)=(w.gym_id,w.member_id)
      where (w.gym_id,w.session_id)=(p_gym,p_session) order by w.ordinal desc limit 100
    ) l) else '[]'::jsonb end);
end $$;

create function studio_private.waitlist_board(p_gym uuid,p_sessions uuid[],p_roster boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym) then raise insufficient_privilege; end if;
  if p_sessions is null or cardinality(p_sessions)>13 or (p_roster and cardinality(p_sessions)<>1)
    then raise invalid_parameter_value; end if;
  return (select coalesce(jsonb_object_agg(s.id,studio_private.waitlist_summary(p_gym,s.id,p_roster)),'{}')
    from (select distinct id from unnest(p_sessions) id where id is not null) s);
end $$;

create function studio_private.waitlist_own_history(p_gym uuid,p_session uuid,p_member uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select studio_private.has_active_gym_access(p_gym,'member') and exists(select from studio_private.class_waitlist w
    where (w.gym_id,w.session_id,w.member_id,w.user_id)=(p_gym,p_session,p_member,studio_private.request_user_id()))
$$;

create function studio_private.waitlist_before_booking() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare limit_seats int; booked int; held int;
begin
  perform studio_private.waitlist_lock(new.gym_id);
  if exists(select from studio_private.class_waitlist w where (w.gym_id,w.session_id,w.member_id)=(new.gym_id,new.session_id,new.member_id)
    and w.state in ('waiting','offered')) then raise check_violation; end if;
  select capacity into limit_seats from public.class_sessions where (gym_id,id)=(new.gym_id,new.session_id);
  select count(*) into booked from public.class_bookings b where (b.gym_id,b.session_id)=(new.gym_id,new.session_id) and b.cancelled_at is null;
  select count(*) into held from studio_private.class_waitlist w where (w.gym_id,w.session_id,w.state)=(new.gym_id,new.session_id,'offered')
    and w.deadline>clock_timestamp();
  if new.cancelled_at is null and booked+held>=limit_seats then raise check_violation; end if;
  return new;
end $$;

create function studio_private.waitlist_after_booking() returns trigger
language plpgsql volatile security definer set search_path='' as $$
begin
  if old.cancelled_at is null and new.cancelled_at is not null then
    perform studio_private.waitlist_advance(new.gym_id,new.session_id);
  end if;
  return null;
end $$;

create function studio_private.waitlist_after_session() returns trigger
language plpgsql volatile security definer set search_path='' as $$
begin
  if new.revision<>old.revision or new.cancelled_at is distinct from old.cancelled_at then
    perform studio_private.waitlist_advance(new.gym_id,new.id);
  end if;
  return null;
end $$;

create function studio_private.waitlist_after_access() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare session uuid; gym uuid; selected_user uuid; selected_member uuid; instructor_affected boolean:=false;
begin
  if tg_table_name='gyms' then
    if new.status='active' then return null; end if;
    gym:=old.id;
  elsif tg_table_name='gym_members' then
    if new.status='active' and old.role=new.role then return null; end if;
    gym:=old.gym_id; selected_user:=old.user_id; instructor_affected:=old.role='trainer';
  elsif tg_table_name='members' then
    if new.status='active' and old.user_id is not distinct from new.user_id then return null; end if;
    gym:=old.gym_id; selected_member:=old.id;
  end if;
  if gym is null then return null; end if;
  perform studio_private.waitlist_lock(gym);
  for session in select distinct w.session_id from studio_private.class_waitlist w
    join public.class_sessions s on (s.gym_id,s.id)=(w.gym_id,w.session_id)
    where w.gym_id=gym and w.state in ('waiting','offered')
      and (tg_table_name='gyms' or selected_member=w.member_id or selected_user=w.user_id or instructor_affected and s.trainer_id=selected_user)
  loop
    perform studio_private.waitlist_advance(gym,session);
  end loop;
  return null;
end $$;

create function studio_private.waitlist_tick(p_limit integer) returns integer
language plpgsql volatile security definer set search_path='' as $$
declare session record; advanced integer:=0;
begin
  if p_limit is null or p_limit not between 1 and 30 then raise invalid_parameter_value; end if;
  if not pg_try_advisory_xact_lock(21612,19) then return 0; end if;
  for session in select w.gym_id,w.session_id from studio_private.class_waitlist w
    join public.class_sessions s on (s.gym_id,s.id)=(w.gym_id,w.session_id)
    where w.state in ('waiting','offered') and (w.deadline<=clock_timestamp() or s.starts_at<=clock_timestamp())
    group by w.gym_id,w.session_id order by min(coalesce(w.deadline,s.starts_at)),w.gym_id,w.session_id limit p_limit
  loop
    advanced:=advanced+studio_private.waitlist_advance(session.gym_id,session.session_id);
  end loop;
  return advanced;
end $$;

create trigger studio_waitlist_before_booking before insert on public.class_bookings
  for each row execute function studio_private.waitlist_before_booking();
create trigger studio_waitlist_booking_release after update of cancelled_at on public.class_bookings
  for each row execute function studio_private.waitlist_after_booking();
create trigger studio_waitlist_schedule_change after update of revision,cancelled_at on public.class_sessions
  for each row execute function studio_private.waitlist_after_session();
create trigger studio_waitlist_gym_access after update of status on public.gyms
  for each row when (old.status is distinct from new.status) execute function studio_private.waitlist_after_access();
create trigger studio_waitlist_role_access after update of status,role on public.gym_members
  for each row when (old.status is distinct from new.status or old.role is distinct from new.role) execute function studio_private.waitlist_after_access();
create trigger studio_waitlist_member_access after update of status,user_id on public.members
  for each row when (old.status is distinct from new.status or old.user_id is distinct from new.user_id) execute function studio_private.waitlist_after_access();

grant create on schema studio_private to studio_class_waitlist_owner;
do $$
declare entry record;
begin
  for entry in select p.proname,p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='studio_private' and p.proname like 'waitlist\_%' escape '\'
  loop
    execute 'revoke all on function '||entry.signature||' from public,anon,authenticated,service_role';
    if entry.proname in ('waitlist_action','waitlist_board') then
      execute 'grant execute on function '||entry.signature||' to authenticated';
    elsif entry.proname='waitlist_tick' then
      execute 'grant execute on function '||entry.signature||' to studio_class_waitlist_worker';
    elsif entry.proname in ('waitlist_advance','waitlist_reserved','waitlist_own_history') then
      execute 'grant execute on function '||entry.signature||' to studio_class_operator';
    end if;
    execute 'alter function '||entry.signature||' owner to studio_class_waitlist_owner';
  end loop;
end $$;
revoke create on schema studio_private from studio_class_waitlist_owner;
revoke studio_class_waitlist_owner from current_user;

create function public.class_waitlist_action(p_gym uuid,p_session uuid,p_revision integer,p_entry uuid,p_request uuid,p_action text)
returns text language sql volatile set search_path='' as $$
  select studio_private.waitlist_action($1,$2,$3,$4,$5,$6)
$$;
create function public.class_waitlist_board(p_gym uuid,p_sessions uuid[],p_roster boolean)
returns jsonb language sql stable set search_path='' as $$
  select studio_private.waitlist_board($1,$2,$3)
$$;
revoke all on function public.class_waitlist_action(uuid,uuid,integer,uuid,uuid,text),public.class_waitlist_board(uuid,uuid[],boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.class_waitlist_action(uuid,uuid,integer,uuid,uuid,text),public.class_waitlist_board(uuid,uuid[],boolean)
  to authenticated;

grant create on schema studio_private to studio_class_operator;
create or replace function studio_private.change_class_booking(p_gym uuid,p_session uuid,p_revision integer,p_request uuid,p_cancel uuid) returns text
language plpgsql volatile security definer set search_path='' as $$
declare customer uuid; occurrence record; prior uuid; old_booking_session uuid; held jsonb;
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
  perform studio_private.waitlist_advance(p_gym,p_session);
  held:=studio_private.waitlist_reserved(p_gym,p_session,customer);
  if held->>'mine'='offered' then return 'waitlist_offer'; end if;
  if held->>'mine'='waiting' then return 'waitlisted'; end if;
  if (select count(*) from public.class_bookings where gym_id=p_gym and session_id=p_session and cancelled_at is null)
    +(held->>'holds')::integer>=occurrence.capacity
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
            or p_view='mine' and customer_role and studio_private.waitlist_own_history(p_gym,s.id,customer)
          when p_view='history' and not customer_role then s.cancelled_at is not null or s.ends_at<=statement_timestamp()
          else s.cancelled_at is null and (case when customer_role then s.starts_at else s.ends_at end)>statement_timestamp()
        end
      order by case when p_view in ('history','mine') then s.starts_at end desc,
        case when p_view not in ('history','mine') then s.starts_at end,s.id
      limit 13 offset greatest(0,least(coalesce(p_offset,0),1200))) row));
end
$$;


revoke create on schema studio_private from studio_class_operator;
revoke studio_class_operator from current_user;
