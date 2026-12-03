create table studio_private.communication_rules (
  gym_id uuid primary key references public.gyms(id),
  membership_days smallint[] not null default array[7,3,1]::smallint[],
  class_minutes smallint[] not null default array[1440,60]::smallint[],
  billing_reminders boolean not null default false,
  quiet_start time not null default '21:00',
  quiet_end time not null default '08:00'
);

create table studio_private.communication_channels (
  gym_id uuid not null references public.gyms(id),
  channel text not null check(channel in ('email','sms','whatsapp')),
  enabled boolean not null default false,
  primary key(gym_id,channel)
);

create table studio_private.communication_preferences (
  gym_id uuid not null,
  recipient uuid not null,
  channel text not null check(channel in ('in_app','email','sms','whatsapp')),
  category text not null check(category in ('transactional','service','marketing')),
  enabled boolean not null,
  contact_verified_at timestamptz,
  revision uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,recipient,channel,category),
  foreign key(gym_id,recipient) references public.gym_members(gym_id,user_id)
);

create table studio_private.communication_consent_log (
  revision uuid primary key,
  gym_id uuid not null,
  recipient uuid not null,
  channel text not null,
  category text not null,
  enabled boolean not null,
  contact_verified_at timestamptz,
  decided_at timestamptz not null default clock_timestamp(),
  provenance text not null check(provenance='portal_self_service_v1'),
  foreign key(gym_id,recipient,channel,category)
    references studio_private.communication_preferences(gym_id,recipient,channel,category)
);

create table studio_private.communication_events (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  recipient uuid not null,
  recipient_role text not null check(recipient_role in ('gym_admin','trainer','member')),
  kind text not null check(kind in ('membership_expiring','membership_expired','workout_assigned','booking_confirmed',
    'class_cancelled','class_rescheduled','class_reminder','payment_recorded','payment_settled','payment_reversed',
    'billing_due','trainer_assigned','trainer_ended')),
  category text generated always as
    (case when kind in ('payment_recorded','payment_settled','payment_reversed','billing_due','booking_confirmed')
      then 'transactional' else 'service' end) stored,
  source_id uuid not null,
  occurrence text not null check(length(occurrence) between 1 and 96),
  member_id uuid,
  source_time timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  visible boolean not null default false,
  read_at timestamptz,
  unique(gym_id,id),
  unique(gym_id,recipient,kind,source_id,occurrence),
  foreign key(gym_id,recipient) references public.gym_members(gym_id,user_id),
  foreign key(gym_id,member_id) references public.members(gym_id,id)
);
create index communication_inbox on studio_private.communication_events(gym_id,recipient,recipient_role,created_at desc,id desc) where visible;
create index communication_unread on studio_private.communication_events(gym_id,recipient,recipient_role) where visible and read_at is null;

create table studio_private.communication_deliveries (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  event_id uuid not null,
  channel text not null check(channel in ('in_app','email','sms','whatsapp')),
  state text not null check(state in ('queued','leased','accepted','delivered','failed','cancelled')),
  preference_revision uuid,
  available_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  attempts smallint not null default 0 check(attempts between 0 and 4),
  generation smallint not null default 0 check(generation between 0 and 1),
  reason text,
  updated_at timestamptz not null default clock_timestamp(),
  unique(event_id,channel),
  unique(gym_id,id),
  foreign key(gym_id,event_id) references studio_private.communication_events(gym_id,id),
  foreign key(preference_revision) references studio_private.communication_consent_log(revision)
);
create index communication_delivery_work on studio_private.communication_deliveries(available_at,id)
  where channel<>'in_app' and state in ('queued','leased','accepted');
create index communication_delivery_history on studio_private.communication_deliveries(gym_id,updated_at desc,id desc);

create table studio_private.communication_delivery_log (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  delivery_id uuid not null,
  channel text not null,
  activity text not null,
  reason text,
  callback_id uuid,
  actor uuid,
  recorded_at timestamptz not null default clock_timestamp(),
  unique(delivery_id,callback_id),
  foreign key(gym_id,delivery_id) references studio_private.communication_deliveries(gym_id,id)
);
create index communication_usage on studio_private.communication_delivery_log(gym_id,channel,recorded_at) where activity='claimed';
create index communication_delivery_log_history on studio_private.communication_delivery_log(gym_id,recorded_at desc,id desc);

create role studio_communication_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_communication_worker nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_communication_owner to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_communication_owner;
grant usage on schema studio_private to studio_communication_worker;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_communication_owner;
revoke studio_tenant_policy_reader from current_user;

-- Read the verification flags from managed Auth without returning contact values.
do $$
begin
  if exists(select from unnest(array['id','email','email_confirmed_at','phone','phone_confirmed_at','is_anonymous','deleted_at','banned_until']) c
    where not has_column_privilege(current_user,'auth.users',c,'SELECT')) then
    raise exception 'Communication migration executor lacks managed Auth read privileges' using errcode='42501';
  end if;
end $$;
create function studio_private.comm_identity(p_user uuid, p_channel text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users u where u.id=p_user and not u.is_anonymous and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and case p_channel
      when 'in_app' then true
      when 'email' then u.email_confirmed_at is not null and u.email is not null and length(btrim(u.email))>0
      when 'sms' then u.phone_confirmed_at is not null and u.phone ~ '^\+?[1-9][0-9]{7,14}$'
      when 'whatsapp' then u.phone_confirmed_at is not null and u.phone ~ '^\+?[1-9][0-9]{7,14}$'
      else false end)
$$;
revoke all on function studio_private.comm_identity(uuid,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.comm_identity(uuid,text) to studio_communication_owner;

create function studio_private.comm_contact_verified_at(p_user uuid,p_channel text) returns timestamptz
language sql stable security definer set search_path='' as $$
  select case p_channel when 'email' then u.email_confirmed_at
    when 'sms' then u.phone_confirmed_at when 'whatsapp' then u.phone_confirmed_at end
  from auth.users u where u.id=p_user
$$;
revoke all on function studio_private.comm_contact_verified_at(uuid,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.comm_contact_verified_at(uuid,text) to studio_communication_owner;

do $$
declare name text;
begin
  foreach name in array array['communication_rules','communication_channels','communication_preferences','communication_consent_log',
    'communication_events','communication_deliveries','communication_delivery_log'] loop
    execute format('alter table studio_private.%I enable row level security',name);
    execute format('revoke all on studio_private.%I from public,anon,authenticated,service_role',name);
    execute format('create policy communication_internal on studio_private.%I to studio_communication_owner using (true) with check (true)',name);
    execute format('grant select on studio_private.%I to studio_communication_owner',name);
  end loop;
end $$;
grant insert,update on studio_private.communication_rules,studio_private.communication_preferences to studio_communication_owner;
grant insert on studio_private.communication_consent_log,studio_private.communication_events,
  studio_private.communication_deliveries,studio_private.communication_delivery_log to studio_communication_owner;
grant update(read_at) on studio_private.communication_events to studio_communication_owner;
grant update(state,available_at,lease_token,lease_until,attempts,generation,reason,updated_at,preference_revision)
  on studio_private.communication_deliveries to studio_communication_owner;

grant select(id,status) on public.gyms to studio_communication_owner;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_communication_owner;
grant select(gym_id,id,user_id,status) on public.members to studio_communication_owner;
grant select(gym_id,timezone) on public.gym_settings to studio_communication_owner;
grant select(gym_id,id,member_id,starts_on,ends_before,price_minor) on public.membership_assignments to studio_communication_owner;
grant select(gym_id,id,member_id,ended_at) on public.workout_assignments to studio_communication_owner;
grant select(gym_id,id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_communication_owner;
grant select(gym_id,id,trainer_id,revision,starts_at,cancelled_at) on public.class_sessions to studio_communication_owner;
grant select(gym_id,id,session_id,member_id,cancelled_at) on public.class_bookings to studio_communication_owner;
grant select(gym_id,obligation_id,amount_minor,reversal_of) on public.payment_entries to studio_communication_owner;
grant select(gym_id,member_id,term_id,recognized_on) on studio_private.billing_obligations to studio_communication_owner;

do $$
declare name text;
begin
  foreach name in array array['gyms','gym_members','members','gym_settings','membership_assignments','workout_assignments',
    'trainer_assignments','class_sessions','class_bookings','payment_entries'] loop
    execute format('create policy communication_source on public.%I for select to studio_communication_owner using (true)',name);
  end loop;
end $$;
create policy communication_obligation on studio_private.billing_obligations for select to studio_communication_owner using (true);

create function studio_private.comm_member(p_gym uuid,p_member uuid) returns uuid
language sql stable set search_path='' as $$
  select user_id from public.members where gym_id=p_gym and id=p_member and status='active'
$$;

create function studio_private.comm_active(p_gym uuid,p_recipient uuid,p_role text,p_member uuid) returns boolean
language sql stable set search_path='' as $$
  select studio_private.comm_identity(p_recipient,'in_app') and exists(
    select 1 from public.gym_members m join public.gyms g on g.id=m.gym_id
    where m.gym_id=p_gym and m.user_id=p_recipient and m.role=p_role and m.status='active' and g.status='active'
    and (p_role<>'member' or exists (select from public.members b where b.gym_id=p_gym and b.user_id=p_recipient
      and b.status='active' and (p_member is null or b.id=p_member))))
$$;

create function studio_private.comm_enqueue(p_gym uuid,p_recipient uuid,p_role text,p_kind text,p_source uuid,
  p_occurrence text,p_member uuid default null,p_source_time timestamptz default null,p_expires timestamptz default null)
returns boolean language plpgsql volatile set search_path='' as $$
declare e studio_private.communication_events%rowtype; inbox boolean; group_name text;
begin
  if p_recipient is null or not studio_private.comm_active(p_gym,p_recipient,p_role,p_member) then return false; end if;
  group_name:=case when p_kind in ('payment_recorded','payment_settled','payment_reversed','billing_due','booking_confirmed')
    then 'transactional' else 'service' end;
  select coalesce((select enabled from studio_private.communication_preferences
    where (gym_id,recipient,channel,category)=(p_gym,p_recipient,'in_app',group_name)),true) into inbox;
  insert into studio_private.communication_events(gym_id,recipient,recipient_role,kind,source_id,occurrence,member_id,source_time,expires_at,visible)
    values(p_gym,p_recipient,p_role,p_kind,p_source,p_occurrence,p_member,p_source_time,p_expires,inbox)
    on conflict(gym_id,recipient,kind,source_id,occurrence) do nothing returning * into e;
  if not found then return false; end if;
  with deliveries as (
    insert into studio_private.communication_deliveries(gym_id,event_id,channel,state,preference_revision)
    select p_gym,e.id,'in_app','delivered',null::uuid where inbox
    union all
    select p_gym,e.id,p.channel,'queued',p.revision from studio_private.communication_preferences p
    join studio_private.communication_channels c using(gym_id,channel)
    where p.gym_id=p_gym and p.recipient=p_recipient and p.category=group_name and p.enabled and c.enabled
      and studio_private.comm_identity(p_recipient,p.channel)
      and p.contact_verified_at=studio_private.comm_contact_verified_at(p_recipient,p.channel)
    returning id,channel,state
  )
  insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity)
    select p_gym,id,channel,state from deliveries;
  return true;
end $$;

-- Trigger inputs are committed application rows. Checkout returns never enter this path.
create function studio_private.comm_source_event() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare kind text; member_user uuid; booking record;
begin
  case tg_table_name
    when 'workout_assignments' then
      perform studio_private.comm_enqueue(new.gym_id,studio_private.comm_member(new.gym_id,new.member_id),
        'member','workout_assigned',new.id,'assigned',new.member_id);
    when 'payment_entries' then
      kind:=case when new.reversal_of is not null then 'payment_reversed'
        when new.method='online' then 'payment_settled' else 'payment_recorded' end;
      perform studio_private.comm_enqueue(new.gym_id,studio_private.comm_member(new.gym_id,new.member_id),
        'member',kind,new.id,'posted',new.member_id);
    when 'trainer_assignments' then
      if tg_op='UPDATE' and (old.ended_at is not null or new.ended_at is null) then return new; end if;
      kind:=case when new.ended_at is null then 'trainer_assigned' else 'trainer_ended' end;
      perform studio_private.comm_enqueue(new.gym_id,studio_private.comm_member(new.gym_id,new.member_id),
        'member',kind,new.id,'assignment',new.member_id);
      perform studio_private.comm_enqueue(new.gym_id,new.trainer_id,'trainer',kind,new.id,'assignment',new.member_id);
    when 'class_bookings' then
      if new.cancelled_at is null then
        perform studio_private.comm_enqueue(new.gym_id,studio_private.comm_member(new.gym_id,new.member_id),
          'member','booking_confirmed',new.id,'booking',new.member_id);
      end if;
    when 'class_sessions' then
      if old.cancelled_at is not null or (new.cancelled_at is null and new.starts_at=old.starts_at) then return new; end if;
      kind:=case when new.cancelled_at is not null then 'class_cancelled' else 'class_rescheduled' end;
      for booking in select b.id,b.member_id from public.class_bookings b
        where b.gym_id=new.gym_id and b.session_id=new.id and b.cancelled_at is null loop
        member_user:=studio_private.comm_member(new.gym_id,booking.member_id);
        perform studio_private.comm_enqueue(new.gym_id,member_user,'member',kind,booking.id,new.revision::text,booking.member_id,new.starts_at);
      end loop;
      perform studio_private.comm_enqueue(new.gym_id,new.trainer_id,'trainer',kind,new.id,new.revision::text,null,new.starts_at);
      perform studio_private.comm_enqueue(new.gym_id,studio_private.request_user_id(),'gym_admin',kind,new.id,new.revision::text,null,new.starts_at);
  end case;
  return new;
end $$;

create trigger communication_workout after insert on public.workout_assignments for each row execute function studio_private.comm_source_event();
create trigger communication_booking after insert on public.class_bookings for each row execute function studio_private.comm_source_event();
create trigger communication_class after update of starts_at,cancelled_at on public.class_sessions for each row execute function studio_private.comm_source_event();
create trigger communication_payment after insert on public.payment_entries for each row execute function studio_private.comm_source_event();
create trigger communication_trainer after insert or update of ended_at on public.trainer_assignments for each row execute function studio_private.comm_source_event();

create function studio_private.comm_stop_ineligible() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare gym uuid; recipient_id uuid; customer_id uuid; class_id uuid;
begin
  case tg_table_name
    when 'gyms' then
      if old.status=new.status or new.status<>'suspended' then return new; end if;
      gym:=old.id;
    when 'gym_members' then
      if old.status=new.status and old.role=new.role then return new; end if;
      if old.status<>'active' then return new; end if;
      gym:=old.gym_id; recipient_id:=old.user_id;
    when 'members' then
      if old.status<>'active' or (old.status=new.status and old.user_id is not distinct from new.user_id) then return new; end if;
      gym:=old.gym_id; customer_id:=old.id;
      if old.user_id is null then return new; end if;
    when 'class_sessions' then
      if old.starts_at=new.starts_at and old.cancelled_at is not distinct from new.cancelled_at then return new; end if;
      gym:=old.gym_id; class_id:=old.id;
  end case;
  with stopped as (
    update studio_private.communication_deliveries d set state='cancelled',reason='ineligible',
      lease_until=null,lease_token=null,updated_at=clock_timestamp()
      from studio_private.communication_events e
      where (e.gym_id,e.id)=(d.gym_id,d.event_id) and e.gym_id=gym and d.state in ('queued','leased','accepted')
        and (recipient_id is null or e.recipient=recipient_id)
        and (customer_id is null or (e.member_id=customer_id and e.recipient_role='member'))
        and (class_id is null or (e.kind in ('class_reminder','booking_confirmed','class_rescheduled')
          and ((e.recipient_role<>'member' and e.source_id=class_id)
            or (e.recipient_role='member' and exists(select from public.class_bookings b
              where b.gym_id=gym and b.session_id=class_id and b.id=e.source_id)))))
      returning d.id,d.channel
  ) insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity,reason)
    select gym,id,channel,'cancelled','ineligible' from stopped;
  return new;
end $$;

create trigger communication_cancel_gym after update of status on public.gyms for each row execute function studio_private.comm_stop_ineligible();
create trigger communication_cancel_role after update of status,role on public.gym_members for each row execute function studio_private.comm_stop_ineligible();
create trigger communication_cancel_member after update of status,user_id on public.members for each row execute function studio_private.comm_stop_ineligible();
create trigger communication_cancel_class after update of starts_at,cancelled_at on public.class_sessions for each row execute function studio_private.comm_stop_ineligible();

grant execute on function studio_private.class_wall_instants(timestamp,text) to studio_communication_owner;

create function studio_private.comm_quiet_until(p_zone text,p_now timestamptz,p_start time,p_end time)
returns timestamptz language sql stable set search_path='' as $$
  select max(candidate.ends)
  from (
    select coalesce((studio_private.class_wall_instants(wall.begins,p_zone))[1],wall.begins at time zone p_zone) as begins,
      wall.ends at time zone p_zone as ends
    from (select ((p_now at time zone p_zone)::date-offset_day)+p_start as begins,
      ((p_now at time zone p_zone)::date-offset_day+case when p_start>p_end then 1 else 0 end)+p_end as ends
      from generate_series(0,1) as offsets(offset_day)) wall
  ) candidate
  where p_start<>p_end and p_now>=candidate.begins and p_now<candidate.ends
$$;

create function studio_private.comm_outstanding(p_gym uuid,p_term uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from studio_private.billing_obligations o
    join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(o.gym_id,o.member_id,o.term_id)
    where (o.gym_id,o.term_id)=(p_gym,p_term) and t.price_minor>coalesce((
      select sum(case when p.reversal_of is null then p.amount_minor else -p.amount_minor end)
      from public.payment_entries p where (p.gym_id,p.obligation_id)=(p_gym,p_term)),0))
$$;

create function studio_private.comm_source_current(p_event studio_private.communication_events) returns boolean
language sql stable set search_path='' as $$
  select (p_event.expires_at is null or p_event.expires_at>statement_timestamp())
    and case
      when p_event.kind in ('class_reminder','booking_confirmed','class_rescheduled') and p_event.recipient_role='member'
        then exists(select from public.class_bookings b join public.class_sessions s on (s.gym_id,s.id)=(b.gym_id,b.session_id)
          where b.gym_id=p_event.gym_id and b.id=p_event.source_id and b.cancelled_at is null
          and s.cancelled_at is null and s.starts_at>statement_timestamp()
          and (p_event.source_time is null or s.starts_at=p_event.source_time))
      when p_event.kind in ('membership_expiring','membership_expired')
        then exists(select from public.membership_assignments t
          where (t.gym_id,t.member_id,t.id)=(p_event.gym_id,p_event.member_id,p_event.source_id)
            and not exists(select from public.membership_assignments n where (n.gym_id,n.member_id)=(t.gym_id,t.member_id)
              and n.id<>t.id and n.starts_on<=t.ends_before and n.ends_before>t.ends_before))
      when p_event.kind='billing_due' then
        coalesce((select r.billing_reminders from studio_private.communication_rules r where r.gym_id=p_event.gym_id),false)
        and studio_private.comm_outstanding(p_event.gym_id,p_event.source_id)
      when p_event.kind='workout_assigned' then exists(select from public.workout_assignments w
        where (w.gym_id,w.id)=(p_event.gym_id,p_event.source_id) and w.ended_at is null)
      when p_event.kind='trainer_assigned' then exists(select from public.trainer_assignments t
        where (t.gym_id,t.id)=(p_event.gym_id,p_event.source_id) and t.ended_at is null)
      else true end
$$;

create function studio_private.comm_plan_reminders() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare event record; total integer:=0;
begin
  for event in
    with clocks as (
      select g.id as gym_id,s.timezone,(now() at time zone s.timezone)::date as day,
        coalesce(r.membership_days,array[7,3,1]::smallint[]) as membership_days,
        coalesce(r.class_minutes,array[1440,60]::smallint[]) as class_minutes,
        coalesce(r.billing_reminders,false) as billing_reminders
      from public.gyms g join public.gym_settings s on s.gym_id=g.id
      left join studio_private.communication_rules r on r.gym_id=g.id where g.status='active'
    ), candidates as (
      select c.gym_id,m.user_id,t.member_id,t.id as source_id,
        case when t.ends_before=c.day then 'membership_expired' else 'membership_expiring' end as kind,
        c.day::text as occurrence,null::timestamptz as source_time,(c.day+1)::timestamp at time zone c.timezone as expires
      from clocks c join public.membership_assignments t on t.gym_id=c.gym_id
      join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
      where t.ends_before between c.day and c.day+30 and t.starts_on<=c.day
        and (t.ends_before=c.day or (t.ends_before-c.day)=any(c.membership_days))
        and not exists(select from public.membership_assignments next_term
          where (next_term.gym_id,next_term.member_id)=(t.gym_id,t.member_id) and next_term.id<>t.id
          and next_term.starts_on<=t.ends_before and next_term.ends_before>t.ends_before)
      union all
      select c.gym_id,m.user_id,b.member_id,b.id,'class_reminder',s.revision||':'||lead.minutes,s.starts_at,s.starts_at
      from clocks c join public.class_sessions s on s.gym_id=c.gym_id
      join public.class_bookings b on (b.gym_id,b.session_id)=(s.gym_id,s.id)
      join public.members m on (m.gym_id,m.id)=(b.gym_id,b.member_id)
      cross join lateral (select min(minutes) as minutes from unnest(c.class_minutes) as limits(minutes)
        where s.starts_at-make_interval(mins=>minutes)<=now()) lead
      where lead.minutes is not null and s.starts_at>now() and s.starts_at<=now()+interval '3 days'
        and s.cancelled_at is null and b.cancelled_at is null
      union all
      select c.gym_id,m.user_id,o.member_id,o.term_id,'billing_due','recognized',null::timestamptz,
        (greatest(o.recognized_on,t.starts_on)+7)::timestamp at time zone c.timezone
      from clocks c join studio_private.billing_obligations o on o.gym_id=c.gym_id
      join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(o.gym_id,o.member_id,o.term_id)
      join public.members m on (m.gym_id,m.id)=(o.gym_id,o.member_id)
      where c.billing_reminders and greatest(o.recognized_on,t.starts_on) between c.day-6 and c.day
        and studio_private.comm_outstanding(c.gym_id,o.term_id)
    )
    select c.* from candidates c
    where c.user_id is not null and studio_private.comm_active(c.gym_id,c.user_id,'member',c.member_id)
      and not exists(select from studio_private.communication_events e where
        (e.gym_id,e.recipient,e.kind,e.source_id,e.occurrence)=(c.gym_id,c.user_id,c.kind,c.source_id,c.occurrence))
    order by c.expires,c.gym_id,c.source_id,c.occurrence limit 250
  loop
    if studio_private.comm_enqueue(event.gym_id,event.user_id,'member',event.kind,event.source_id,event.occurrence,
      event.member_id,event.source_time,event.expires) then total:=total+1; end if;
  end loop;
  return total;
end $$;

create function studio_private.comm_can_deliver(p_delivery studio_private.communication_deliveries, p_event studio_private.communication_events)
returns boolean language sql stable set search_path='' as $$
  select studio_private.comm_active(p_event.gym_id,p_event.recipient,p_event.recipient_role,p_event.member_id)
    and studio_private.comm_identity(p_event.recipient,p_delivery.channel)
    and studio_private.comm_source_current(p_event)
    and exists(select from studio_private.communication_channels c join studio_private.communication_preferences p using(gym_id,channel)
      where (p.gym_id,p.recipient,p.channel,p.category,p.revision)=
        (p_event.gym_id,p_event.recipient,p_delivery.channel,p_event.category,p_delivery.preference_revision)
      and p.enabled and c.enabled and p.contact_verified_at=studio_private.comm_contact_verified_at(p_event.recipient,p_delivery.channel))
$$;

create function studio_private.comm_claim() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d studio_private.communication_deliveries%rowtype; e studio_private.communication_events%rowtype;
  moment timestamptz:=clock_timestamp(); wake timestamptz; zone text; result text;
begin
  select * into d from studio_private.communication_deliveries q
  where q.channel<>'in_app' and q.state in ('queued','leased','accepted') and q.available_at<=moment
  order by q.available_at,q.id limit 1 for update skip locked;
  if not found then return null; end if;
  select * into e from studio_private.communication_events where id=d.event_id;
  if not studio_private.comm_can_deliver(d,e) then result:='cancelled';
  elsif d.state='accepted' or d.attempts>=4 then result:='failed';
  else
    select s.timezone,studio_private.comm_quiet_until(s.timezone,moment,coalesce(r.quiet_start,'21:00'),coalesce(r.quiet_end,'08:00'))
      into zone,wake from public.gym_settings s left join studio_private.communication_rules r using(gym_id) where s.gym_id=d.gym_id;
    if zone is null then result:='cancelled'; end if;
  end if;
  if result is not null then
    update studio_private.communication_deliveries set state=result,lease_token=null,lease_until=null,updated_at=moment,
      reason=case when result='cancelled' then 'ineligible' when d.state='accepted' then 'receipt_unconfirmed' else 'attempt_limit' end
    where id=d.id returning * into d;
    insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity,reason)
      values(d.gym_id,d.id,d.channel,d.state,d.reason);
    return '{"state":"skipped"}';
  end if;
  if wake is null then
    -- A budget lock covers competing claims for the same gym and external channel.
    perform pg_advisory_xact_lock(hashtextextended(d.gym_id::text||':'||d.channel,1515));
    select case
      when count(*)>=60 then date_trunc('day',moment,'UTC')+interval '24 hours'
      when count(*) filter(where recorded_at>=date_trunc('minute',moment))>=6
        then date_trunc('minute',moment)+interval '1 minute'
      end into wake
    from studio_private.communication_delivery_log
    where gym_id=d.gym_id and channel=d.channel and activity='claimed' and recorded_at>=date_trunc('day',moment,'UTC');
  end if;
  if wake is not null then
    update studio_private.communication_deliveries set available_at=wake where id=d.id;
    return '{"state":"deferred"}';
  end if;
  update studio_private.communication_deliveries set state='leased',attempts=attempts+1,lease_token=gen_random_uuid(),
    lease_until=moment+interval '2 minutes',available_at=moment+interval '2 minutes',updated_at=moment
    where id=d.id returning * into d;
  insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity)
    values(d.gym_id,d.id,d.channel,'claimed');
  return jsonb_build_object('state','leased','id',d.id,'lease',d.lease_token,'channel',d.channel,
    'kind',e.kind,'attempt',d.attempts,'generation',d.generation);
end $$;

create function studio_private.comm_result(p_delivery uuid,p_lease uuid,p_outcome text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare d studio_private.communication_deliveries%rowtype; e studio_private.communication_events%rowtype;
  moment timestamptz:=clock_timestamp();
begin
  if p_outcome is null or p_outcome not in ('accepted','timeout','retryable','rate_limited','rejected','invalid_recipient','permanent','invalid_template') then
    raise invalid_parameter_value;
  end if;
  select * into d from studio_private.communication_deliveries where id=p_delivery
    and state='leased' and lease_token=p_lease and lease_until>moment for update;
  if not found then return false; end if;
  select * into e from studio_private.communication_events where id=d.event_id;
  if not studio_private.comm_can_deliver(d,e) then d.state:='cancelled'; p_outcome:='ineligible';
  elsif p_outcome='accepted' then d.state:='accepted';
  elsif p_outcome in ('timeout','retryable','rate_limited') and d.attempts<4 then d.state:='queued';
  else d.state:='failed';
  end if;
  update studio_private.communication_deliveries set state=d.state,updated_at=moment,reason=p_outcome,
    lease_token=case when d.state='accepted' then p_lease end,lease_until=null,
    available_at=case when d.state='accepted' then moment+interval '15 minutes'
      when p_outcome='rate_limited' then moment+interval '2 minutes'
      else moment+make_interval(secs=>15*(1<<d.attempts)) end
    where id=d.id;
  insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity,reason)
    values(d.gym_id,d.id,d.channel,d.state,p_outcome);
  return d.state='accepted';
end $$;

create function studio_private.comm_callback(p_delivery uuid,p_lease uuid,p_callback uuid,p_delivered boolean) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare d studio_private.communication_deliveries%rowtype;
begin
  if p_callback is null or p_delivered is null then return false; end if;
  select * into d from studio_private.communication_deliveries
    where id=p_delivery and state='accepted' and lease_token=p_lease for update;
  if not found then return false; end if;
  insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity,callback_id)
    values(d.gym_id,d.id,d.channel,case when p_delivered then 'delivered' else 'failed' end,p_callback)
    on conflict(delivery_id,callback_id) do nothing;
  if not found then return false; end if;
  update studio_private.communication_deliveries set state=case when p_delivered then 'delivered' else 'failed' end,
    lease_token=null,updated_at=clock_timestamp(),reason=case when p_delivered then null else 'rejected' end where id=d.id;
  return true;
end $$;

create function studio_private.comm_inbox(p_gym uuid,p_role text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); zone text;
begin
  if p_role is null or not studio_private.has_active_gym_access(p_gym,p_role)
    or not studio_private.comm_identity(actor,'in_app') then raise insufficient_privilege; end if;
  if p_offset is null or p_offset not between 0 and 2400 then raise invalid_parameter_value; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  return jsonb_build_object(
    'unread',(select count(*) from studio_private.communication_events e
      where (e.gym_id,e.recipient,e.recipient_role)=(p_gym,actor,p_role) and e.visible and e.read_at is null
        and studio_private.comm_active(p_gym,actor,p_role,e.member_id)),
    'items',coalesce((select jsonb_agg(to_jsonb(rows) order by rows.created_at desc,rows.id desc) from (
      select e.id,e.kind,e.created_at,(e.created_at at time zone coalesce(zone,'UTC'))::date as day,
        e.read_at is not null as read, e.category
      from studio_private.communication_events e
      where (e.gym_id,e.recipient,e.recipient_role)=(p_gym,actor,p_role) and e.visible
        and studio_private.comm_active(p_gym,actor,p_role,e.member_id)
      order by e.created_at desc,e.id desc offset p_offset limit 13
    ) rows),'[]'::jsonb),
    'preferences',coalesce((select jsonb_agg(jsonb_build_object('channel',p.channel,'category',p.category,'enabled',
      p.enabled and (p.channel='in_app' or coalesce(p.contact_verified_at=studio_private.comm_contact_verified_at(actor,p.channel),false)),'updated_at',p.updated_at))
      from studio_private.communication_preferences p where (p.gym_id,p.recipient)=(p_gym,actor)),'[]'::jsonb),
    'verified',jsonb_build_object('email',studio_private.comm_identity(actor,'email'),'sms',studio_private.comm_identity(actor,'sms'),
      'whatsapp',studio_private.comm_identity(actor,'whatsapp')),
    'timezone',zone
  );
end $$;

create function studio_private.comm_admin(p_gym uuid,p_offset integer,p_failed boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app') then raise insufficient_privilege; end if;
  if p_offset is null or p_offset not between 0 and 2400 then raise invalid_parameter_value; end if;
  return jsonb_build_object(
    'rules',coalesce((select to_jsonb(r)-'gym_id' from studio_private.communication_rules r where r.gym_id=p_gym),
      '{"membership_days":[7,3,1],"class_minutes":[1440,60],"billing_reminders":false,"quiet_start":"21:00:00","quiet_end":"08:00:00"}'::jsonb),
    'timezone',(select timezone from public.gym_settings where gym_id=p_gym),
    'usage',(select jsonb_agg(jsonb_build_object('channel',ch.channel,'used',ch.used,'enabled',ch.enabled)) from (
      select c.channel,
        coalesce((select enabled from studio_private.communication_channels cfg where (cfg.gym_id,cfg.channel)=(p_gym,c.channel)),false) as enabled,
        (select count(*) from studio_private.communication_delivery_log l where (l.gym_id,l.channel)=(p_gym,c.channel)
          and l.activity='claimed' and l.recorded_at>=date_trunc('day',now(),'UTC')) as used
      from unnest(array['email','sms','whatsapp']) c(channel)
    ) ch),
    'counts',(select jsonb_build_object('queued',count(*) filter(where state in ('queued','leased')),
      'accepted',count(*) filter(where state='accepted'),'failed',count(*) filter(where state='failed'),
      'delivered',count(*) filter(where state='delivered'))
      from studio_private.communication_deliveries where gym_id=p_gym),
    'history',coalesce((select jsonb_agg(to_jsonb(rows) order by rows.updated_at desc,rows.id desc) from (
      select d.id,e.kind,d.channel,d.state,d.attempts,d.generation,d.reason,d.updated_at,
        (select coalesce(jsonb_agg(to_jsonb(l) order by l.recorded_at desc,l.id desc),'[]'::jsonb)
          from (select log.id,log.activity,log.reason,log.recorded_at from studio_private.communication_delivery_log log
            where log.gym_id=d.gym_id and log.delivery_id=d.id order by log.recorded_at desc,log.id desc limit 12) l) as audit
      from studio_private.communication_deliveries d join studio_private.communication_events e on (e.gym_id,e.id)=(d.gym_id,d.event_id)
      where d.gym_id=p_gym and (not coalesce(p_failed,false) or d.state='failed')
      order by d.updated_at desc,d.id desc offset p_offset limit 13
    ) rows),'[]'::jsonb)
  );
end $$;

create function studio_private.comm_mark(p_gym uuid,p_role text,p_event uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id();
begin
  if p_role is null or not studio_private.has_active_gym_access(p_gym,p_role)
    or not studio_private.comm_identity(actor,'in_app') then raise insufficient_privilege; end if;
  update studio_private.communication_events e set read_at=clock_timestamp()
  where (e.gym_id,e.recipient,e.recipient_role)=(p_gym,actor,p_role) and e.visible and e.read_at is null
    and (p_event is null or e.id=p_event) and studio_private.comm_active(p_gym,actor,p_role,e.member_id);
  return found;
end $$;

create function studio_private.comm_preference(p_gym uuid,p_channel text,p_category text,p_enabled boolean) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); version uuid; verified_at timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym) or not studio_private.comm_identity(actor,'in_app') then raise insufficient_privilege; end if;
  if p_channel is null or p_category is null or p_enabled is null
    or p_channel not in ('in_app','email','sms','whatsapp') or p_category not in ('transactional','service','marketing')
    then raise invalid_parameter_value; end if;
  if p_enabled and not studio_private.comm_identity(actor,p_channel) then return false; end if;
  verified_at:=studio_private.comm_contact_verified_at(actor,p_channel);
  insert into studio_private.communication_preferences as p(gym_id,recipient,channel,category,enabled,contact_verified_at)
    values(p_gym,actor,p_channel,p_category,p_enabled,verified_at)
    on conflict(gym_id,recipient,channel,category) do update
      set enabled=excluded.enabled,revision=excluded.revision,updated_at=excluded.updated_at,contact_verified_at=excluded.contact_verified_at
      where p.enabled is distinct from excluded.enabled or p.contact_verified_at is distinct from excluded.contact_verified_at
      returning revision into version;
  if not found then return true; end if;
  insert into studio_private.communication_consent_log(revision,gym_id,recipient,channel,category,enabled,contact_verified_at,provenance)
    values(version,p_gym,actor,p_channel,p_category,p_enabled,verified_at,'portal_self_service_v1');
  if not p_enabled and p_channel<>'in_app' then
    with stopped as (
      update studio_private.communication_deliveries d set state='cancelled',reason='consent_withdrawn',
        lease_token=null,lease_until=null,updated_at=clock_timestamp()
      from studio_private.communication_events e
      where (e.gym_id,e.id)=(d.gym_id,d.event_id) and (e.gym_id,e.recipient,e.category,d.channel)=(p_gym,actor,p_category,p_channel)
        and d.state in ('queued','leased','accepted') returning d.id
    )
    insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity,reason,actor)
      select p_gym,id,p_channel,'cancelled','consent_withdrawn',actor from stopped;
  end if;
  return true;
end $$;

create function studio_private.comm_save_rules(p_gym uuid,p_days smallint[],p_minutes smallint[],p_billing boolean,p_start time,p_end time)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app') then raise insufficient_privilege; end if;
  if p_days is null or p_minutes is null or p_billing is null or p_start is null or p_end is null
    or cardinality(p_days)>6 or cardinality(p_minutes)>6
    or exists(select from unnest(p_days) d where d is null or d not between 1 and 30)
    or exists(select from unnest(p_minutes) m where m is null or m not between 15 and 2880)
    then raise invalid_parameter_value; end if;
  insert into studio_private.communication_rules(gym_id,membership_days,class_minutes,billing_reminders,quiet_start,quiet_end)
    values(p_gym,array(select distinct d from unnest(p_days) d order by d desc),
      array(select distinct m from unnest(p_minutes) m order by m desc),p_billing,p_start,p_end)
    on conflict(gym_id) do update set membership_days=excluded.membership_days,class_minutes=excluded.class_minutes,
      billing_reminders=excluded.billing_reminders,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end;
  return true;
end $$;

create function studio_private.comm_resend(p_gym uuid,p_delivery uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); d studio_private.communication_deliveries%rowtype;
  e studio_private.communication_events%rowtype;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') or not studio_private.comm_identity(actor,'in_app')
    then raise insufficient_privilege; end if;
  select * into d from studio_private.communication_deliveries
    where (gym_id,id)=(p_gym,p_delivery) and state='failed' and channel<>'in_app' and generation=0
      and reason in ('rejected','invalid_recipient','permanent','invalid_template') for update;
  if not found then return false; end if;
  select * into e from studio_private.communication_events where id=d.event_id;
  if not studio_private.comm_can_deliver(d,e) then return false; end if;
  update studio_private.communication_deliveries set state='queued',attempts=0,generation=1,reason=null,lease_token=null,lease_until=null,
    available_at=clock_timestamp(),updated_at=clock_timestamp() where id=d.id;
  insert into studio_private.communication_delivery_log(gym_id,delivery_id,channel,activity,actor)
    values(d.gym_id,d.id,d.channel,'resent',actor);
  return true;
end $$;

grant create on schema studio_private to studio_communication_owner;
do $$
declare procedure_name record;
begin
  for procedure_name in
    select p.proname,p.oid::regprocedure::text as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='studio_private' and p.proname like 'comm\_%' escape '\'
      and p.proname not in ('comm_identity','comm_contact_verified_at')
  loop
    execute 'revoke all on function '||procedure_name.signature||' from public,anon,authenticated,service_role';
    if procedure_name.proname in ('comm_inbox','comm_admin','comm_mark','comm_preference','comm_save_rules','comm_resend') then
      execute 'grant execute on function '||procedure_name.signature||' to authenticated';
    elsif procedure_name.proname in ('comm_plan_reminders','comm_claim','comm_result','comm_callback') then
      execute 'grant execute on function '||procedure_name.signature||' to studio_communication_worker';
    end if;
    execute 'alter function '||procedure_name.signature||' owner to studio_communication_owner';
  end loop;
end $$;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;

create function public.communication_inbox(p_gym uuid,p_role text,p_offset integer) returns jsonb
language sql stable set search_path='' as $$select studio_private.comm_inbox($1,$2,$3)$$;
create function public.communication_admin(p_gym uuid,p_offset integer,p_failed boolean) returns jsonb
language sql stable set search_path='' as $$select studio_private.comm_admin($1,$2,$3)$$;
create function public.communication_mark(p_gym uuid,p_role text,p_event uuid) returns boolean
language sql volatile set search_path='' as $$select studio_private.comm_mark($1,$2,$3)$$;
create function public.communication_preference(p_gym uuid,p_channel text,p_category text,p_enabled boolean) returns boolean
language sql volatile set search_path='' as $$select studio_private.comm_preference($1,$2,$3,$4)$$;
create function public.communication_save_rules(p_gym uuid,p_days smallint[],p_minutes smallint[],p_billing boolean,p_start time,p_end time) returns boolean
language sql volatile set search_path='' as $$select studio_private.comm_save_rules($1,$2,$3,$4,$5,$6)$$;
create function public.communication_resend(p_gym uuid,p_delivery uuid) returns boolean
language sql volatile set search_path='' as $$select studio_private.comm_resend($1,$2)$$;

revoke all on function public.communication_inbox(uuid,text,integer),public.communication_admin(uuid,integer,boolean),
  public.communication_mark(uuid,text,uuid),public.communication_preference(uuid,text,text,boolean),
  public.communication_save_rules(uuid,smallint[],smallint[],boolean,time,time),public.communication_resend(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.communication_inbox(uuid,text,integer),public.communication_admin(uuid,integer,boolean),
  public.communication_mark(uuid,text,uuid),public.communication_preference(uuid,text,text,boolean),
  public.communication_save_rules(uuid,smallint[],smallint[],boolean,time,time),public.communication_resend(uuid,uuid) to authenticated;
