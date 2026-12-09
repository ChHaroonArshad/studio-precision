-- Announcements reuse communication_events for recipient snapshots and read state.
-- No delivery channel is enabled and no announcement generates an external message.
create table studio_private.announcements (
  id uuid primary key,
  gym_id uuid not null references public.gyms(id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  audience text not null check (audience in ('all','plan','selected')),
  plan_id uuid,
  member_numbers text[] not null,
  publish_on date not null,
  expires_on date not null check (expires_on>publish_on and expires_on-publish_on<=366),
  timezone text not null,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  revision integer not null default 1 check (revision>0),
  created_by uuid not null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  published_at timestamptz,
  published_by uuid,
  archived_at timestamptz,
  archived_by uuid,
  recipient_count integer not null default 0 check (recipient_count between 0 and 5000),
  foreign key(gym_id,plan_id) references public.membership_plans(gym_id,id),
  foreign key(gym_id,created_by) references public.gym_members(gym_id,user_id),
  foreign key(gym_id,published_by) references public.gym_members(gym_id,user_id),
  foreign key(gym_id,archived_by) references public.gym_members(gym_id,user_id),
  check ((audience='plan')=(plan_id is not null)),
  check (case when audience='selected' then cardinality(member_numbers) between 1 and 50 else cardinality(member_numbers)=0 end),
  check ((published_at is null)=(published_by is null) and (archived_at is null)=(archived_by is null)),
  check ((status='draft' and published_at is null and archived_at is null)
    or (status='published' and published_at is not null and archived_at is null)
    or (status='archived' and archived_at is not null))
);
create index announcements_by_gym on studio_private.announcements(gym_id,created_at desc,id);
create index announcement_recipient_source on studio_private.communication_events(gym_id,source_id,recipient)
  where kind='announcement_published';

alter table studio_private.announcements enable row level security;
revoke all on studio_private.announcements from public,anon,authenticated,service_role;
alter table studio_private.communication_events drop constraint communication_events_kind_check,
  add constraint communication_events_kind_check check(kind in (
    'membership_expiring','membership_expired','workout_assigned','booking_confirmed','class_cancelled','class_rescheduled',
    'class_reminder','payment_recorded','payment_settled','payment_reversed','billing_due','trainer_assigned','trainer_ended',
    'class_waitlist_offer','crm_follow_up','announcement_published'
  ));

create role studio_announcement_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_announcement_writer to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_announcement_writer;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_announcement_writer;
revoke studio_tenant_policy_reader from current_user;
grant execute on function studio_private.comm_identity(uuid,text) to studio_announcement_writer;

grant select on studio_private.announcements to studio_announcement_writer;
grant insert (id,gym_id,title,message,audience,plan_id,member_numbers,publish_on,expires_on,timezone,created_by),
  update (title,message,audience,plan_id,member_numbers,publish_on,expires_on,timezone,status,revision,updated_at,
    published_at,published_by,archived_at,archived_by,recipient_count) on studio_private.announcements to studio_announcement_writer;
grant select(gym_id,recipient,recipient_role,kind,source_id,member_id,source_time,expires_at,visible,read_at),
  insert(gym_id,recipient,recipient_role,kind,source_id,occurrence,member_id,source_time,expires_at,visible),
  update(visible) on studio_private.communication_events to studio_announcement_writer;
grant select(gym_id,recipient,channel,category,enabled) on studio_private.communication_preferences to studio_announcement_writer;
grant select(gym_id,timezone) on public.gym_settings to studio_announcement_writer;
grant select(gym_id,id,name) on public.membership_plans to studio_announcement_writer;
grant select(gym_id,member_id,plan_id,starts_on,ends_before) on public.membership_assignments to studio_announcement_writer;
grant select(gym_id,id,user_id,member_number,status) on public.members to studio_announcement_writer;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_announcement_writer;

create policy announcement_admin_read on studio_private.announcements for select to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_admin_create on studio_private.announcements for insert to studio_announcement_writer
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin') and created_by=studio_private.request_user_id());
create policy announcement_admin_change on studio_private.announcements for update to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_member_read on studio_private.announcements for select to studio_announcement_writer
  using (status='published' and studio_private.has_active_gym_access(gym_id,'member') and exists (
    select from studio_private.communication_events e where e.gym_id=announcements.gym_id and e.source_id=announcements.id
      and e.kind='announcement_published' and e.recipient=studio_private.request_user_id() and e.recipient_role='member'
      and e.visible and e.source_time<=statement_timestamp() and e.expires_at>statement_timestamp()
  ));
create policy announcement_inbox_scope on studio_private.communication_events for select to studio_announcement_writer
  using (kind='announcement_published' and recipient_role='member' and (
    studio_private.has_active_gym_access(gym_id,'gym_admin')
    or (recipient=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'member')
      and studio_private.comm_identity(recipient,'in_app') and exists (
      select from public.members m where m.gym_id=communication_events.gym_id and m.id=communication_events.member_id
        and m.status='active' and m.user_id=communication_events.recipient
    ))
  ));
create policy announcement_inbox_write on studio_private.communication_events for insert to studio_announcement_writer
  with check (kind='announcement_published' and recipient_role='member' and member_id is not null
    and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_inbox_hide on studio_private.communication_events for update to studio_announcement_writer
  using (kind='announcement_published' and studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check (kind='announcement_published' and not visible and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_member_scope on public.members for select to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin')
    or (status='active' and user_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'member')));
create policy announcement_membership_scope on public.gym_members for select to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_plans_scope on public.membership_plans for select to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_terms_scope on public.membership_assignments for select to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_settings_scope on public.gym_settings for select to studio_announcement_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_preferences_scope on studio_private.communication_preferences for select to studio_announcement_writer
  using (channel='in_app' and category='service' and studio_private.has_active_gym_access(gym_id,'gym_admin'));

create function studio_private.announcement_board(p_gym uuid,p_role text,p_search text,p_status text,p_page int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare admin boolean := p_role='gym_admin'; term text := coalesce(p_search,'');
begin
  if p_role is null or p_role not in ('gym_admin','member')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app')
    or not studio_private.has_active_gym_access(p_gym,p_role) then raise insufficient_privilege; end if;
  if p_status is null or p_status not in ('all','draft','published','archived')
    or char_length(term)>100 or p_page is null or p_page not between 1 and 101 then raise invalid_parameter_value; end if;
  return jsonb_build_object(
    'timezone',case when admin then (select timezone from public.gym_settings where gym_id=p_gym) end,
    'items',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) from (
      select a.id,a.title,a.message,a.status,a.created_at,a.publish_on,a.expires_on,a.timezone,
        case when admin then a.revision end as revision,case when admin then a.audience end as audience,
        case when admin then a.plan_id end as plan_id,case when admin then a.member_numbers end as member_numbers,
        case when admin then a.published_at end as published_at,case when admin then a.archived_at end as archived_at,
        case when admin then a.recipient_count end as recipient_count
      from studio_private.announcements a where a.gym_id=p_gym
        and (admin or a.status='published') and (p_status='all' or a.status=p_status)
        and (term='' or strpos(lower(a.title),lower(term))>0)
      order by a.created_at desc,a.id offset ((p_page-1)*12) limit 13
    ) x)
  );
end $$;

create function studio_private.announcement_write(p_gym uuid,p_id uuid,p_action text,p_revision integer,p_data jsonb)
returns text language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid := studio_private.request_user_id(); a studio_private.announcements%rowtype;
  zone text; title_value text; body_value text; scope text; plan uuid; numbers text[];
  starts date; expires date; opens_at timestamptz; closes_at timestamptz;
  recipients integer; target_count integer; recipient_rows jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') or actor is null then raise insufficient_privilege; end if;
  if p_id is null or p_action is null or p_action not in ('create','edit','publish','archive') then return 'invalid'; end if;
  if p_action<>'create' then
    select * into a from studio_private.announcements where gym_id=p_gym and id=p_id for update;
    if not found or a.revision is distinct from p_revision then return 'stale'; end if;
  end if;
  if p_action='archive' then
    if a.status='archived' then return 'stale'; end if;
    update studio_private.announcements set status='archived',archived_at=clock_timestamp(),
      archived_by=actor,revision=revision+1,updated_at=clock_timestamp() where id=p_id and gym_id=p_gym;
    update studio_private.communication_events set visible=false where gym_id=p_gym and source_id=p_id and kind='announcement_published';
    return 'archived';
  end if;

  if p_action='publish' then
    if a.status<>'draft' then return 'stale'; end if;
    opens_at:=a.publish_on::timestamp at time zone a.timezone;
    closes_at:=a.expires_on::timestamp at time zone a.timezone;
    if closes_at<=clock_timestamp() or closes_at<=opens_at then return 'invalid_dates'; end if;
    -- Materialize a single bounded recipient snapshot. Incorporate the scheduled
    -- gym-local date for plan targeting and current membership for every audience.
    select count(*)::int,coalesce(jsonb_agg(jsonb_build_object('id',eligible.id,'user_id',eligible.user_id)),'[]'::jsonb)
      into target_count,recipient_rows from (
      select m.id,m.user_id from public.members m join public.gym_members gm
        on (gm.gym_id,gm.user_id)=(m.gym_id,m.user_id)
      where m.gym_id=p_gym and m.status='active' and gm.role='member' and gm.status='active'
        and studio_private.comm_identity(m.user_id,'in_app')
        and (a.audience<>'selected' or m.member_number=any(a.member_numbers))
        and (a.audience<>'plan' or exists (
          select from public.membership_assignments t where t.gym_id=p_gym and t.member_id=m.id and t.plan_id=a.plan_id
            and t.starts_on<=greatest(a.publish_on,(clock_timestamp() at time zone a.timezone)::date)
            and t.ends_before>greatest(a.publish_on,(clock_timestamp() at time zone a.timezone)::date)
        ))
      order by m.id limit 5001
    ) eligible;
    if a.audience='selected' and target_count<>cardinality(a.member_numbers) then return 'invalid_audience'; end if;
    if target_count>5000 then return 'audience_limit'; end if;
    insert into studio_private.communication_events(gym_id,recipient,recipient_role,kind,source_id,occurrence,member_id,source_time,expires_at,visible)
      select p_gym,r.user_id,'member','announcement_published',p_id,'publication',r.id,opens_at,closes_at,true
      from jsonb_to_recordset(recipient_rows) r(id uuid,user_id uuid)
      where not exists (select from studio_private.communication_preferences pref where pref.gym_id=p_gym
        and pref.recipient=r.user_id and pref.channel='in_app' and pref.category='service' and not pref.enabled);
    get diagnostics recipients=row_count;
    if recipients=0 then return 'no_recipients'; end if;
    update studio_private.announcements set status='published',published_at=clock_timestamp(),published_by=actor,
      recipient_count=recipients,revision=revision+1,updated_at=clock_timestamp() where id=p_id and gym_id=p_gym;
    return 'published';
  end if;

  if p_action='edit' and a.status<>'draft' then return 'stale'; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'timezone_required'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or jsonb_typeof(p_data->'numbers') is distinct from 'array' then return 'invalid'; end if;
  if jsonb_array_length(p_data->'numbers')>50 then return 'invalid'; end if;
  title_value:=btrim(p_data->>'title'); body_value:=btrim(p_data->>'message'); scope:=p_data->>'audience';
  begin
    plan:=nullif(p_data->>'plan','')::uuid;
    if coalesce(p_data->>'starts','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_data->>'expires','') !~ '^\d{4}-\d{2}-\d{2}$'
      then return 'invalid_dates'; end if;
    starts:=(p_data->>'starts')::date; expires:=(p_data->>'expires')::date;
  exception when data_exception then return 'invalid'; end;
  select coalesce(array_agg(distinct btrim(x) order by btrim(x)),'{}'::text[]) into numbers
    from jsonb_array_elements_text(p_data->'numbers') x;
  if coalesce(char_length(title_value),0) not between 1 and 120 or coalesce(char_length(body_value),0) not between 1 and 2000
    or scope is null or scope not in ('all','plan','selected') then return 'invalid'; end if;
  if expires<=starts or expires-starts>366 or starts<(clock_timestamp() at time zone zone)::date then return 'invalid_dates'; end if;
  if (scope='plan')<>(plan is not null) or (scope='selected')<>(cardinality(numbers)>0)
    or exists (select from unnest(numbers) n where n is null or char_length(n) not between 1 and 60)
    or (plan is not null and not exists(select from public.membership_plans where gym_id=p_gym and id=plan))
    or (scope='selected' and cardinality(numbers)<>(select count(*) from public.members m join public.gym_members gm
      on (gm.gym_id,gm.user_id)=(m.gym_id,m.user_id)
      where m.gym_id=p_gym and m.member_number=any(numbers) and m.status='active' and gm.role='member' and gm.status='active'
        and studio_private.comm_identity(m.user_id,'in_app')))
    then return 'invalid_audience'; end if;
  if p_action='create' then
    insert into studio_private.announcements(id,gym_id,title,message,audience,plan_id,member_numbers,publish_on,expires_on,timezone,created_by)
      values(p_id,p_gym,title_value,body_value,scope,plan,numbers,starts,expires,zone,actor) on conflict do nothing;
    if not found then return 'stale'; end if;
  else
    update studio_private.announcements set title=title_value,message=body_value,audience=scope,plan_id=plan,member_numbers=numbers,
      publish_on=starts,expires_on=expires,timezone=zone,revision=revision+1,updated_at=clock_timestamp() where id=p_id and gym_id=p_gym;
  end if;
  return 'saved';
end $$;

grant create on schema studio_private to studio_announcement_writer;
alter function studio_private.announcement_board(uuid,text,text,text,int) owner to studio_announcement_writer;
alter function studio_private.announcement_write(uuid,uuid,text,int,jsonb) owner to studio_announcement_writer;
revoke create on schema studio_private from studio_announcement_writer;
revoke studio_announcement_writer from current_user;
create function public.announcement_board(p_gym uuid,p_role text,p_search text,p_status text,p_page int)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.announcement_board($1,$2,$3,$4,$5) $$;
create function public.announcement_write(p_gym uuid,p_id uuid,p_action text,p_revision int,p_data jsonb)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.announcement_write($1,$2,$3,$4,$5) $$;
revoke all on function public.announcement_board(uuid,text,text,text,int),public.announcement_write(uuid,uuid,text,int,jsonb),
  studio_private.announcement_board(uuid,text,text,text,int),studio_private.announcement_write(uuid,uuid,text,int,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.announcement_board(uuid,text,text,text,int),public.announcement_write(uuid,uuid,text,int,jsonb),
  studio_private.announcement_board(uuid,text,text,text,int),studio_private.announcement_write(uuid,uuid,text,int,jsonb)
  to authenticated;

-- Keep the original inbox and mark semantics for non-announcement events.
grant studio_communication_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_communication_owner;
set local role studio_communication_owner;
create or replace function studio_private.comm_inbox(p_gym uuid,p_role text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); zone text;
begin
  if p_role is null or not studio_private.has_active_gym_access(p_gym,p_role)
    or not studio_private.comm_identity(actor,'in_app') then raise insufficient_privilege; end if;
  if p_offset is null or p_offset not between 0 and 2400 then raise invalid_parameter_value; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  return jsonb_build_object(
    'unread',(select count(*) from studio_private.communication_events e
      where (e.gym_id,e.recipient,e.recipient_role)=(p_gym,actor,p_role) and e.visible
        and (e.kind<>'announcement_published' or (e.source_time<=statement_timestamp() and e.expires_at>statement_timestamp())) and e.read_at is null
        and studio_private.comm_active(p_gym,actor,p_role,e.member_id)),
    'items',coalesce((select jsonb_agg(to_jsonb(rows) order by rows.created_at desc,rows.id desc) from (
      select e.id,e.kind,e.created_at,(e.created_at at time zone coalesce(zone,'UTC'))::date as day,
        e.read_at is not null as read, e.category
      from studio_private.communication_events e
      where (e.gym_id,e.recipient,e.recipient_role)=(p_gym,actor,p_role) and e.visible
        and (e.kind<>'announcement_published' or (e.source_time<=statement_timestamp() and e.expires_at>statement_timestamp()))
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
create or replace function studio_private.comm_mark(p_gym uuid,p_role text,p_event uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id();
begin
  if p_role is null or not studio_private.has_active_gym_access(p_gym,p_role)
    or not studio_private.comm_identity(actor,'in_app') then raise insufficient_privilege; end if;
  update studio_private.communication_events e set read_at=clock_timestamp()
  where (e.gym_id,e.recipient,e.recipient_role)=(p_gym,actor,p_role) and e.visible
    and (e.kind<>'announcement_published' or (e.source_time<=statement_timestamp() and e.expires_at>statement_timestamp())) and e.read_at is null
    and (p_event is null or e.id=p_event) and studio_private.comm_active(p_gym,actor,p_role,e.member_id);
  return found;
end $$;
reset role;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;
