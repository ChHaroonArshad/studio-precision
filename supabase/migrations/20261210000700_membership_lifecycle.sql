-- Access state changes are separate from the immutable purchase and renewal chain.
alter table public.membership_assignments
  add column access_state text not null default 'available' check(access_state in ('available','suspended','cancelled')),
  add column access_revision integer not null default 0 check(access_revision>=0),
  add column access_changed_at timestamptz,
  add constraint membership_access_revision_evidence check (
    (access_revision=0 and access_state='available' and access_changed_at is null) or
    (access_revision>0 and access_changed_at is not null)
  );
grant select(access_state,access_revision,access_changed_at) on public.membership_assignments to authenticated;

create table studio_private.membership_access_events (
  gym_id uuid not null,
  member_id uuid not null,
  term_id uuid not null,
  revision integer not null check(revision>0),
  action text not null check(action in ('suspend','resume','cancel')),
  previous_state text not null check(previous_state in ('current','upcoming','suspended')),
  resulting_state text not null check(resulting_state in ('available','suspended','cancelled')),
  reason text not null check(length(btrim(reason)) between 1 and 500 and reason !~ '[[:cntrl:]]'),
  actor_id uuid not null references auth.users(id) on delete restrict,
  effective_at timestamptz not null,
  primary key(gym_id,term_id,revision),
  foreign key(gym_id,member_id,term_id) references public.membership_assignments(gym_id,member_id,id) on delete restrict,
  check((action='suspend' and previous_state='current' and resulting_state='suspended')
     or (action='resume' and previous_state='suspended' and resulting_state='available')
     or (action='cancel' and resulting_state='cancelled'))
);
create index membership_access_event_period on studio_private.membership_access_events(gym_id,effective_at)
  where action='cancel';
alter table studio_private.membership_access_events enable row level security;
revoke all on studio_private.membership_access_events from public,anon,authenticated,service_role;

create function studio_private.membership_status(p_start date,p_end date,p_access text,p_day date)
returns text language sql immutable strict set search_path='' as $$
  select case when p_access='cancelled' then 'cancelled' when p_day>=p_end then 'expired'
    when p_day<p_start then 'upcoming' when p_access='suspended' then 'suspended' else 'current' end
$$;
revoke all on function studio_private.membership_status(date,date,text,date) from public,anon,authenticated,service_role;

create role studio_membership_lifecycle_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_membership_lifecycle_writer to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_membership_lifecycle_writer;
grant create on schema studio_private to studio_membership_lifecycle_writer;
grant studio_tenant_policy_reader,studio_attendance_writer to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text),studio_private.request_user_id(),
  studio_private.lock_attendance_visit(uuid,uuid) to studio_membership_lifecycle_writer;
revoke studio_tenant_policy_reader,studio_attendance_writer from current_user;
grant execute on function studio_private.membership_status(date,date,text,date) to studio_membership_lifecycle_writer;
grant execute on function studio_private.valid_membership_benefits(text[]) to studio_membership_lifecycle_writer;
grant select(id,gym_id,member_id,starts_on,ends_before,access_state,access_revision),
  update(access_state,access_revision,access_changed_at) on public.membership_assignments to studio_membership_lifecycle_writer;
grant select(gym_id,timezone) on public.gym_settings to studio_membership_lifecycle_writer;
grant select(gym_id,term_id,revision,action,previous_state,resulting_state,reason,actor_id,effective_at),
  insert(gym_id,member_id,term_id,revision,action,previous_state,resulting_state,reason,actor_id,effective_at)
  on studio_private.membership_access_events to studio_membership_lifecycle_writer;
create policy membership_lifecycle_terms_read on public.membership_assignments for select to studio_membership_lifecycle_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy membership_lifecycle_terms_write on public.membership_assignments for update to studio_membership_lifecycle_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy membership_lifecycle_timezone on public.gym_settings for select to studio_membership_lifecycle_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy membership_lifecycle_event_staff_read on studio_private.membership_access_events for select to studio_membership_lifecycle_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy membership_lifecycle_event_append on studio_private.membership_access_events for insert to studio_membership_lifecycle_writer
  with check(studio_private.has_active_gym_access(gym_id,'gym_admin') and actor_id=(select studio_private.request_user_id()));

set role studio_membership_lifecycle_writer;
create function studio_private.transition_membership(p_gym uuid,p_term uuid,p_revision integer,p_action text,p_reason text,p_confirm boolean)
returns text language plpgsql volatile security definer set search_path='' as $$
declare member_key uuid; term record; actor uuid; zone text; previous text; resulting text; moment timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_revision is null or p_revision not between 0 and 2147483646 or p_action is null or p_action not in ('suspend','resume','cancel')
    or p_confirm is distinct from true or p_reason is null or length(btrim(p_reason)) not between 1 and 500
    or p_reason ~ '[[:cntrl:]]' then return 'invalid'; end if;
  select member_id into member_key from public.membership_assignments where gym_id=p_gym and id=p_term;
  if not found then return 'missing'; end if;
  perform studio_private.lock_attendance_visit(p_gym,member_key);
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select starts_on,ends_before,access_state,access_revision into term from public.membership_assignments
    where gym_id=p_gym and member_id=member_key and id=p_term for update;
  if not found then return 'missing'; end if;
  if term.access_revision is distinct from p_revision then return 'stale'; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'unconfigured'; end if;
  actor:=studio_private.request_user_id();
  if actor is null then raise insufficient_privilege; end if;
  moment:=clock_timestamp();
  previous:=studio_private.membership_status(term.starts_on,term.ends_before,term.access_state,(moment at time zone zone)::date);
  resulting:=case when p_action='suspend' and previous='current' then 'suspended'
    when p_action='resume' and previous='suspended' then 'available'
    when p_action='cancel' and previous in ('current','upcoming','suspended') then 'cancelled' end;
  if resulting is null then return 'invalid_transition'; end if;
  update public.membership_assignments set access_state=resulting,access_revision=p_revision+1,access_changed_at=moment
    where gym_id=p_gym and member_id=member_key and id=p_term and access_revision=p_revision;
  if not found then return 'stale'; end if;
  insert into studio_private.membership_access_events(gym_id,member_id,term_id,revision,action,previous_state,resulting_state,reason,actor_id,effective_at)
    values(p_gym,member_key,p_term,p_revision+1,p_action,previous,resulting,btrim(p_reason),actor,moment);
  return 'saved';
end $$;

create function studio_private.read_membership_access_events(p_gym uuid,p_term uuid,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 then raise invalid_parameter_value; end if;
  return coalesce((select jsonb_agg(to_jsonb(events) order by events.revision desc) from (
    select revision,action,previous_state,resulting_state,reason,effective_at,
      actor_id=(select studio_private.request_user_id()) as changed_by_you
    from studio_private.membership_access_events where gym_id=p_gym and term_id=p_term
    order by revision desc offset ((p_page-1)*20) limit 21
  ) events),'[]'::jsonb);
end $$;
reset role;
revoke create on schema studio_private from studio_membership_lifecycle_writer;
revoke studio_membership_lifecycle_writer from current_user;

create function public.transition_membership(p_gym uuid,p_term uuid,p_revision integer,p_action text,p_reason text,p_confirm boolean)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.transition_membership($1,$2,$3,$4,$5,$6) $$;
create function public.read_membership_access_events(p_gym uuid,p_term uuid,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.read_membership_access_events($1,$2,$3) $$;
revoke all on function public.transition_membership(uuid,uuid,integer,text,text,boolean),
  studio_private.transition_membership(uuid,uuid,integer,text,text,boolean),
  public.read_membership_access_events(uuid,uuid,integer),studio_private.read_membership_access_events(uuid,uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.transition_membership(uuid,uuid,integer,text,text,boolean),
  studio_private.transition_membership(uuid,uuid,integer,text,text,boolean),
  public.read_membership_access_events(uuid,uuid,integer),studio_private.read_membership_access_events(uuid,uuid,integer)
  to authenticated;

-- These specialized roles use term reads solely as evidence of current access.
create policy membership_eligibility_classes on public.membership_assignments as restrictive for select
  to studio_class_operator,studio_class_waitlist_owner using(access_state='available');
create policy membership_eligibility_announcements on public.membership_assignments as restrictive for select
  to studio_announcement_writer using(access_state='available');
create policy membership_eligibility_retention on public.membership_assignments as restrictive for select
  to studio_retention_reader using(access_state='available');

-- Access states affect eligibility and operational reports, not purchased terms or billing.
grant select(access_state) on public.membership_assignments to studio_attendance_writer,studio_payment_operator,
  studio_member_directory_reader,studio_communication_owner,studio_class_operator,studio_class_waitlist_owner,studio_retention_reader,studio_announcement_writer;
grant execute on function studio_private.membership_status(date,date,text,date)
  to studio_payment_operator,studio_member_directory_reader,studio_report_reader;
grant select(gym_id,term_id,revision,action,resulting_state,effective_at)
  on studio_private.membership_access_events to studio_report_reader;
create policy membership_lifecycle_report on studio_private.membership_access_events for select to studio_report_reader
  using(studio_private.has_active_gym_access(gym_id,'gym_admin'));

grant studio_attendance_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_attendance_writer;
set role studio_attendance_writer;

create function studio_private.attendance_term_allowed(p_gym uuid,p_member uuid,p_day date,p_grace integer,p_require_term boolean)
returns boolean language sql stable set search_path='' as $$
  select not exists(select from public.membership_assignments t
    where (t.gym_id,t.member_id)=(p_gym,p_member) and t.starts_on<=p_day and t.ends_before>p_day
      and t.access_state<>'available')
    and (not p_require_term or exists(select from public.membership_assignments t
      where (t.gym_id,t.member_id)=(p_gym,p_member) and t.access_state='available'
        and t.starts_on<=p_day and t.ends_before>p_day-p_grace))
$$;
revoke all on function studio_private.attendance_term_allowed(uuid,uuid,date,integer,boolean) from public,anon,authenticated,service_role;

create function studio_private.attendance_eligible_candidates(p_gym uuid,p_members uuid[])
returns uuid[] language plpgsql stable security definer set search_path='' as $$
declare settings record; local_day date;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_members is null or cardinality(p_members)>8 or array_position(p_members,null) is not null then raise invalid_parameter_value; end if;
  select timezone,attendance_grace_days,attendance_visits_enabled into settings from public.gym_settings where gym_id=p_gym;
  if not found then return '{}'::uuid[]; end if;
  local_day:=(statement_timestamp() at time zone settings.timezone)::date;
  return array(select m.id from public.members m where m.gym_id=p_gym and m.id=any(p_members) and m.status='active'
    and studio_private.attendance_term_allowed(p_gym,m.id,local_day,settings.attendance_grace_days::integer,settings.attendance_visits_enabled));
end $$;
revoke all on function studio_private.attendance_eligible_candidates(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function studio_private.attendance_eligible_candidates(uuid,uuid[]) to authenticated;

create or replace function studio_private.record_attendance(p_gym_id uuid,p_member_id uuid,p_expected_date date)
returns text language plpgsql volatile security definer set search_path='' as $$
declare settings record; moment timestamptz; local_day date;
begin
  if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;
  if p_member_id is null then return 'not_eligible'; end if;
  perform studio_private.lock_attendance_visit(p_gym_id,p_member_id);
  if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;
  select timezone,attendance_visits_enabled,attendance_grace_days into settings from public.gym_settings where gym_id=p_gym_id;
  if not found or not exists(select from public.members m where m.gym_id=p_gym_id and m.id=p_member_id and m.status='active')
    then return 'not_eligible'; end if;
  moment:=clock_timestamp();
  local_day:=(moment at time zone settings.timezone)::date;
  if local_day is distinct from p_expected_date then return 'date_changed'; end if;
  if exists(select from public.attendance a where a.gym_id=p_gym_id and a.member_id=p_member_id and a.attendance_date=local_day)
    then return 'already_checked_in'; end if;
  if exists(select from public.attendance a where a.gym_id=p_gym_id and a.member_id=p_member_id and a.session_tracked and a.checked_out_at is null)
    then return 'previous_visit_open'; end if;
  if not studio_private.attendance_term_allowed(p_gym_id,p_member_id,local_day,settings.attendance_grace_days::integer,settings.attendance_visits_enabled)
    then return 'membership_ineligible'; end if;
  insert into public.attendance(gym_id,member_id,timezone,checked_in_at,session_tracked)
    values(p_gym_id,p_member_id,settings.timezone,moment,settings.attendance_visits_enabled) on conflict do nothing;
  return case when found then 'recorded' else 'already_checked_in' end;
end $$;
reset role;
revoke create on schema studio_private from studio_attendance_writer;
revoke studio_attendance_writer from current_user;

create function public.attendance_eligible_candidates(p_gym uuid,p_members uuid[])
returns uuid[] language sql stable security invoker set search_path='' as $$ select studio_private.attendance_eligible_candidates($1,$2) $$;
revoke all on function public.attendance_eligible_candidates(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.attendance_eligible_candidates(uuid,uuid[]) to authenticated;

grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set role studio_payment_operator;

create or replace function studio_private.admin_membership_register(p_gym uuid,p_filters jsonb,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  zone text; today date; chosen_plan uuid; from_date date; through_date date; options jsonb;
  needle text:=lower(coalesce(p_filters->>'search',''));
  status_filter text:=coalesce(p_filters->>'status','all');
  sort_order text:=coalesce(p_filters->>'sort','latest');
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if jsonb_typeof(p_filters) is distinct from 'object' or p_page is null or p_page not between 1 and 10000
    or length(needle)>200 or status_filter not in ('all','current','upcoming','expired','suspended','cancelled')
    or sort_order not in ('latest','expiry') then raise invalid_parameter_value; end if;
  begin
    chosen_plan:=nullif(p_filters->>'plan','')::uuid;
    if coalesce(p_filters->>'from','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      or coalesce(p_filters->>'to','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then raise invalid_parameter_value; end if;
    from_date:=nullif(p_filters->>'from','')::date;
    through_date:=nullif(p_filters->>'to','')::date;
  exception when data_exception then raise invalid_parameter_value; end;
  if from_date>through_date then raise invalid_parameter_value; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) into options from (
    select id,name from public.membership_plans where gym_id=p_gym order by (id is not distinct from chosen_plan) desc,name,id limit 201
  ) q;
  return jsonb_build_object(
    'timezone',zone,'today',today,'plans',options,
    'invalid_selection',chosen_plan is not null and not (options @> jsonb_build_array(jsonb_build_object('id',chosen_plan))),
    'rows',coalesce((
      with selected as materialized (
        select t.id,t.previous_id,t.plan_name,t.starts_on,t.ends_before,t.duration_months,
          t.price_minor::text as price_minor,t.currency,t.currency_minor_digits,t.access_state,
          jsonb_build_object('id',m.id,'full_name',m.full_name,'member_number',m.member_number) as member
        from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
        where t.gym_id=p_gym and today is not null
          and (chosen_plan is null or t.plan_id=chosen_plan)
          and (from_date is null or t.ends_before>=from_date) and (through_date is null or t.ends_before<=through_date)
          and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
          and (status_filter='all' or status_filter=studio_private.membership_status(t.starts_on,t.ends_before,t.access_state,today))
        order by case when sort_order='expiry' then t.ends_before end, t.starts_on desc,t.id
        offset ((p_page-1)*20) limit 21
      ), balances as materialized (
        select * from studio_private.recognized_term_totals(p_gym,null,array(select id from selected))
      )
      select jsonb_agg(to_jsonb(s)||jsonb_build_object('balance',
        case when b.term_id is not null then jsonb_build_object('paid',b.paid::text,'outstanding',b.outstanding::text) end)
        order by case when sort_order='expiry' then s.ends_before end,s.starts_on desc,s.id)
      from selected s left join balances b on b.term_id=s.id
    ),'[]'::jsonb)
  );
end $$;
reset role;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;

grant studio_member_directory_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_member_directory_reader;
set role studio_member_directory_reader;

create or replace function studio_private.admin_member_directory(p_gym uuid,p_filters jsonb,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  needle text:=lower(coalesce(p_filters->>'search',''));
  account_state text:=coalesce(p_filters->>'status','all');
  term_state text:=coalesce(p_filters->>'membership','all');
  sort_order text:=coalesce(p_filters->>'sort','name');
  plan uuid; trainer uuid; fresh_from date; fresh_to date; zone text; today date;
  lower_bound timestamptz; upper_bound timestamptz;
  plan_options jsonb; trainer_options jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or jsonb_typeof(p_filters) is distinct from 'object'
    or length(needle)>200 or account_state not in ('all','active','archived')
    or term_state not in ('all','current','upcoming','expired','suspended','cancelled','none')
    or sort_order not in ('name','name-desc','number') then raise invalid_parameter_value; end if;
  begin
    plan:=nullif(p_filters->>'plan','')::uuid;
    trainer:=nullif(p_filters->>'trainer','')::uuid;
    if coalesce(p_filters->>'joinedFrom','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      or coalesce(p_filters->>'joinedTo','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then raise invalid_parameter_value; end if;
    fresh_from:=nullif(p_filters->>'joinedFrom','')::date;
    fresh_to:=nullif(p_filters->>'joinedTo','')::date;
  exception when data_exception then raise invalid_parameter_value; end;
  if fresh_from>fresh_to then raise invalid_parameter_value; end if;

  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  lower_bound:=fresh_from::timestamp at time zone zone;
  upper_bound:=(fresh_to+1)::timestamp at time zone zone;

  -- A selected option is included even if it sorts past the normal option limit.
  select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) into plan_options
  from (select id,name from public.membership_plans where gym_id=p_gym
    order by (id is not distinct from plan) desc,name,id limit 201) q;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) into trainer_options
  from (select gm.user_id as id,coalesce(p.full_name,'Trainer '||left(gm.user_id::text,8)) as name
    from public.gym_members gm left join public.profiles p on p.id=gm.user_id
    where gm.gym_id=p_gym and gm.role='trainer' and gm.status='active'
    order by (gm.user_id is not distinct from trainer) desc,name,gm.user_id limit 201) q;

  return jsonb_build_object(
    'plans',plan_options,'trainers',trainer_options,
    'needs_timezone',zone is null and (plan is not null or term_state<>'all' or fresh_from is not null or fresh_to is not null),
    'invalid_selection',
      (plan is not null and not (plan_options @> jsonb_build_array(jsonb_build_object('id',plan))))
      or (trainer is not null and not (trainer_options @> jsonb_build_array(jsonb_build_object('id',trainer)))),
    'rows',coalesce((select jsonb_agg(to_jsonb(q)
      order by case when sort_order='name' then q.full_name end,
        case when sort_order='name-desc' then q.full_name end desc,q.member_number) from (
      select m.id,m.full_name,m.member_number,m.status
      from public.members m
      left join lateral (
        select t.id,t.plan_id,studio_private.membership_status(t.starts_on,t.ends_before,t.access_state,today) as effective_status
        from public.membership_assignments t where (t.gym_id,t.member_id)=(m.gym_id,m.id)
          and (plan is not null or term_state<>'all')
        order by case when t.starts_on<=today and t.ends_before>today then 0 when t.starts_on>today then 1 else 2 end,
          case when t.starts_on>today then t.starts_on end, t.starts_on desc,t.id
        limit 1
      ) t on true
      where m.gym_id=p_gym and (account_state='all' or m.status=account_state)
        and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
        and (plan is null or (today is not null and t.plan_id=plan))
        and (term_state='all' or (today is not null and
          (case when term_state='none' then t.id is null else term_state=t.effective_status end)))
        and (fresh_from is null or m.created_at>=lower_bound) and (fresh_to is null or m.created_at<upper_bound)
        and (trainer is null or (
          trainer_options @> jsonb_build_array(jsonb_build_object('id',trainer))
          and exists(select from public.trainer_assignments a
            where (a.gym_id,a.member_id,a.trainer_id)=(p_gym,m.id,trainer) and a.ended_at is null)
        ))
      order by case when sort_order='name' then m.full_name end,
        case when sort_order='name-desc' then m.full_name end desc,m.member_number
      offset ((p_page-1)*20) limit 21
    ) q),'[]'::jsonb)
  );
end $$;

create or replace function studio_private.admin_member_overview(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  zone text;
  today date;
  month_start timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  month_start:=date_trunc('month',today::timestamp) at time zone zone;
  return (
    with active_terms as materialized (
      select t.id,t.member_id,m.full_name,t.plan_name,t.ends_before from public.membership_assignments t
      join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
      where t.gym_id=p_gym and m.status='active' and studio_private.membership_status(t.starts_on,t.ends_before,t.access_state,today)='current'
    )
    select jsonb_build_object(
      'active_trainers',(select count(*) from public.gym_members where gym_id=p_gym and role='trainer' and status='active'),
      'active_members',(select count(*) from public.members where gym_id=p_gym and status='active'),
      'active_memberships',case when today is not null then (select count(distinct member_id) from active_terms) end,
      'expiring_memberships',case when today is not null then (select count(distinct member_id) from active_terms where ends_before<=today+14) end,
      'expired_memberships',case when today is not null then (
        select count(distinct t.member_id) from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
        where t.gym_id=p_gym and m.status='active' and studio_private.membership_status(t.starts_on,t.ends_before,t.access_state,today)='expired'
          and not exists(select from public.membership_assignments d where (d.gym_id,d.member_id)=(p_gym,t.member_id)
            and d.starts_on<=today and d.ends_before>today)
      ) end,
      'expiring_soon',coalesce((select jsonb_agg(to_jsonb(t) order by t.ends_before,t.id) from (
        select id,member_id,full_name,plan_name,ends_before from active_terms where ends_before<=today+14
        order by ends_before,id limit 5
      ) t),'[]'::jsonb),
      'registered_this_month',case when month_start is not null then (
        select count(*) from public.members where gym_id=p_gym and created_at>=month_start and created_at<=statement_timestamp()
      ) end,
      'recent_registrations',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc,m.id desc) from (
        select id,full_name,member_number,created_at from public.members where gym_id=p_gym
          order by created_at desc,id desc limit 5
      ) m),'[]'::jsonb),
      'popular_plans',coalesce((select jsonb_agg(to_jsonb(p) order by p.members desc,p.plan_name) from (
        select plan_name,count(distinct member_id) as members from active_terms group by plan_name order by members desc,plan_name limit 5
      ) p),'[]'::jsonb)
    )
  );
end $$;
reset role;
revoke create on schema studio_private from studio_member_directory_reader;
revoke studio_member_directory_reader from current_user;

grant studio_report_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_report_reader;
set role studio_report_reader;

create or replace function studio_private.gym_report_slice(p_gym uuid,p_from date,p_to date,p_plan uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare zone text; today date; first_day date; last_day date; starts timestamptz; stops timestamptz; grain integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return jsonb_build_object('kind','unconfigured'); end if;
  if p_plan is not null and not exists(select from public.membership_plans where gym_id=p_gym and id=p_plan) then
    return '{"kind":"plan_unavailable"}';
  end if;
  today:=(statement_timestamp() at time zone zone)::date;
  last_day:=coalesce(p_to,today);
  first_day:=coalesce(p_from,greatest(date '0001-01-01',last_day-29));
  if not isfinite(first_day) or not isfinite(last_day)
    or first_day<date '0001-01-01' or last_day>today or first_day>last_day or last_day-first_day>365
    then raise exception using errcode='22023',message='Invalid report period'; end if;
  starts:=first_day::timestamp at time zone zone;
  stops:=least(statement_timestamp(),(last_day+1)::timestamp at time zone zone);
  grain:=case when last_day-first_day<31 then 1 else 7 end;

  return (
    with terms as materialized (
      select id,member_id,previous_id,plan_id,plan_name,starts_on,ends_before,price_minor,currency,currency_minor_digits
      from public.membership_assignments where gym_id=p_gym and (p_plan is null or plan_id=p_plan)
    ), term_state as (
      select distinct on (t.member_id) t.member_id,t.plan_id,t.plan_name,
        studio_private.membership_status(t.starts_on,t.ends_before,coalesce(change.resulting_state,'available'),last_day) as state
      from terms t left join lateral (
        select e.resulting_state from studio_private.membership_access_events e
        where e.gym_id=p_gym and e.term_id=t.id and e.effective_at<stops order by e.revision desc limit 1
      ) change on true
      order by t.member_id,case when t.starts_on<=last_day and t.ends_before>last_day then 1 when t.starts_on>last_day then 2 else 3 end,
        case when t.starts_on>last_day then t.starts_on end,t.starts_on desc,t.id
    ), plan_names as (
      select plan_id,plan_name,count(*)::int as members from term_state where state='current' group by plan_id,plan_name
    ), plans as (
      select plan_name,sum(members)::int as members from plan_names group by plan_name
    ), visits as (
      select a.attendance_date as day,count(*)::int as total from public.attendance a
      where a.gym_id=p_gym and a.attendance_date between first_day and last_day
        and (p_plan is null or exists(select from terms t where t.member_id=a.member_id
          and t.starts_on<=a.attendance_date and t.ends_before>a.attendance_date)) group by day
    ), registrations as (
      select (m.created_at at time zone zone)::date as day,count(*)::int as total from public.members m
      where m.gym_id=p_gym and p_plan is null and m.created_at>=starts and m.created_at<stops group by day
    ), sales as (
      select count(*) as total from studio_private.billing_obligations o join terms t on (t.member_id,t.id)=(o.member_id,o.term_id)
      where o.gym_id=p_gym and o.recognized_on between first_day and last_day
    ), scoped_ledger as materialized (
      select e.method,e.reversal_of,e.amount_minor,e.recorded_on,t.currency,t.currency_minor_digits,
        case when e.reversal_of is null then e.amount_minor else -e.amount_minor end as delta
      from public.payment_entries e join terms t on t.id=e.obligation_id
      where e.gym_id=p_gym and e.recorded_on between first_day and last_day
    ), method_totals as (
      select currency,currency_minor_digits as digits,method,sum(delta)::text as net,
        coalesce(sum(amount_minor) filter(where reversal_of is null),0)::text as gross,
        coalesce(sum(amount_minor) filter(where reversal_of is not null),0)::text as reversed
      from scoped_ledger group by currency,currency_minor_digits,method
    ), monthly as (
      select date_trunc('month',recorded_on::timestamp)::date as month,currency,currency_minor_digits as digits,sum(delta)::text as net
      from scoped_ledger group by 1,2,3
    ), scheduled_workouts as (
      select count(*)::int as total from public.workout_assignments where gym_id=p_gym and scheduled_on between first_day and last_day
    ), workout_completions as (
      select (completed_at at time zone timezone)::date as day,count(*)::int as total from public.workout_assignments
      where gym_id=p_gym and completed_at is not null
        and (completed_at at time zone timezone)::date between first_day and last_day group by day
    ), trainers as (
      select count(*) filter(where assigned_at<stops and (ended_at is null or ended_at>=stops))::int as active,
        count(distinct trainer_id) filter(where assigned_at<stops and (ended_at is null or ended_at>=stops))::int as coaches,
        count(*) filter(where assigned_at>=starts and assigned_at<stops)::int as started,
        count(*) filter(where ended_at>=starts and ended_at<stops)::int as ended
      from public.trainer_assignments where gym_id=p_gym and assigned_at<stops and (ended_at is null or ended_at>=starts)
    ), session_scope as (
      select id,capacity,ends_at,cancelled_at,least(statement_timestamp(),(last_day+1)::timestamp at time zone timezone) as cutoff
      from public.class_sessions where gym_id=p_gym and (starts_at at time zone timezone)::date between first_day and last_day
    ), sessions as (
      select id,capacity,cutoff,cancelled_at<cutoff as cancelled,
        (cancelled_at is null or cancelled_at>=cutoff) and ends_at<=cutoff as completed from session_scope
    ), booking_stats as (
      select count(*)::int as bookings,count(*) filter(where b.cancelled_at<s.cutoff)::int as member_cancelled,
        count(*) filter(where s.cancelled and (b.cancelled_at is null or b.cancelled_at>=s.cutoff))::int as class_cancelled_seats,
        count(*) filter(where s.completed and (b.cancelled_at is null or b.cancelled_at>=s.cutoff))::int as occupied
      from sessions s join public.class_bookings b on b.gym_id=p_gym and b.session_id=s.id and b.booked_at<s.cutoff
    ), class_stats as (
      select count(*)::int as sessions,count(*) filter(where cancelled)::int as class_cancelled,
        count(*) filter(where completed)::int as completed,coalesce(sum(capacity) filter(where completed),0)::int as capacity
      from sessions
    ), paid_to_date as (
      select obligation_id,sum(case when reversal_of is null then amount_minor else -amount_minor end) as net
      from public.payment_entries where gym_id=p_gym and recorded_on<=last_day group by obligation_id
    ), obligation_totals as (
      select t.currency,t.currency_minor_digits,sum(t.price_minor) as billed,sum(t.price_minor-coalesce(p.net,0)) as outstanding,
        count(*)::int as terms,count(*) filter(where coalesce(p.net,0)>0 and p.net<t.price_minor)::int as partial,
        count(*) filter(where coalesce(p.net,0)=t.price_minor)::int as settled
      from terms t left join paid_to_date p on p.obligation_id=t.id where t.starts_on<=last_day
        and exists(select 1 from studio_private.billing_obligations o
          where (o.gym_id,o.member_id,o.term_id)=(p_gym,t.member_id,t.id) and o.recognized_on<=last_day)
      group by t.currency,t.currency_minor_digits
    ), collection_totals as (
      select e.currency,e.currency_minor_digits,coalesce(sum(e.amount_minor) filter(where e.reversal_of is null),0) as gross,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is not null),0) as reversed,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is null and e.method='cash'),0) as cash,
        coalesce(sum(e.amount_minor) filter(where e.reversal_of is null and e.method='bank_transfer'),0) as bank,
        count(*) filter(where e.reversal_of is not null)::int as reversal_count
      from scoped_ledger e group by e.currency,e.currency_minor_digits
    ), money as (
      select coalesce(c.currency,b.currency) as currency,coalesce(c.currency_minor_digits,b.currency_minor_digits) as digits,
        coalesce(c.gross,0)::text as gross,coalesce(c.reversed,0)::text as reversed,(coalesce(c.gross,0)-coalesce(c.reversed,0))::text as net,
        coalesce(c.cash,0)::text as cash,coalesce(c.bank,0)::text as bank,coalesce(c.reversal_count,0) as reversal_count,
        coalesce(b.billed,0)::text as billed,coalesce(b.outstanding,0)::text as outstanding,
        coalesce(b.terms,0) as terms,coalesce(b.partial,0) as partial,coalesce(b.settled,0) as settled
      from collection_totals c full join obligation_totals b using (currency,currency_minor_digits)
    ), event_counts as (
      select day,total as attendance,0 as completions,0 as registrations from visits
      union all select day,0,total,0 from workout_completions where p_plan is null
      union all select day,0,0,total from registrations
    ), aggregate_days as (
      select (day-first_day)/grain as bucket,sum(attendance)::int as attendance,sum(completions)::int as completions,sum(registrations)::int as registrations
      from event_counts group by bucket
    ), trend as (
      select first_day+i*grain as day, least(last_day,first_day+(i+1)*grain-1) as through,
        coalesce(a.attendance,0) as attendance,coalesce(a.completions,0) as completions,coalesce(a.registrations,0) as registrations
      from generate_series(0,(last_day-first_day)/grain) i left join aggregate_days a on a.bucket=i
    )
    select jsonb_build_object(
      'kind','ready','timezone',zone,'today',today,'from',first_day,'to',last_day,'grain',grain,
      'plan',p_plan,
      'plan_options',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name,p.id),'[]') from (
        select id,name from public.membership_plans where gym_id=p_gym order by (id=p_plan) desc nulls last,name,id limit 200
      ) p),
      'registrations',case when p_plan is null then (select coalesce(sum(total),0) from registrations) end,
      'sold',(select total from sales),
      'methods',(select coalesce(jsonb_agg(to_jsonb(m) order by currency,digits,method),'[]') from method_totals m),
      'monthly',(select coalesce(jsonb_agg(to_jsonb(m) order by month,currency,digits),'[]') from monthly m),
      'membership',(select jsonb_build_object('active',count(*) filter(where state='current'),
        'expired',count(*) filter(where state='expired'),'upcoming',count(*) filter(where state='upcoming'),
        'suspended',count(*) filter(where state='suspended'),'cancelled',count(*) filter(where state='cancelled'),
        'cancellations',(select count(*) from studio_private.membership_access_events e join terms t on t.id=e.term_id
          where e.gym_id=p_gym and e.action='cancel' and e.effective_at>=starts and e.effective_at<stops),
        'renewals',(select count(*) from terms where previous_id is not null and starts_on between first_day and last_day)) from term_state),
      'plans',(select coalesce(jsonb_agg(to_jsonb(p) order by members desc,plan_name),'[]') from plans p),
      'attendance',(select coalesce(sum(total),0) from visits),
      'workouts',jsonb_build_object('scheduled',(select total from scheduled_workouts),'completed',(select coalesce(sum(total),0) from workout_completions)),
      'trainers',(select to_jsonb(t) from trainers t),
      'classes',(select to_jsonb(c)||to_jsonb(b) from class_stats c cross join booking_stats b),
      'money',(select coalesce(jsonb_agg(to_jsonb(m) order by currency,digits),'[]') from money m),
      'trend',(select jsonb_agg(to_jsonb(t) order by day) from trend t))
  );
end
$$;
reset role;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;

grant studio_communication_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_communication_owner;
set role studio_communication_owner;

create or replace function studio_private.comm_source_current(p_event studio_private.communication_events) returns boolean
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
          where (t.gym_id,t.member_id,t.id)=(p_event.gym_id,p_event.member_id,p_event.source_id) and t.access_state='available'
            and not exists(select from public.membership_assignments n where (n.gym_id,n.member_id)=(t.gym_id,t.member_id)
              and n.access_state='available' and n.id<>t.id and n.starts_on<=t.ends_before and n.ends_before>t.ends_before))
      when p_event.kind='billing_due' then
        coalesce((select r.billing_reminders from studio_private.communication_rules r where r.gym_id=p_event.gym_id),false)
        and studio_private.comm_outstanding(p_event.gym_id,p_event.source_id)
      when p_event.kind='workout_assigned' then exists(select from public.workout_assignments w
        where (w.gym_id,w.id)=(p_event.gym_id,p_event.source_id) and w.ended_at is null)
      when p_event.kind='trainer_assigned' then exists(select from public.trainer_assignments t
        where (t.gym_id,t.id)=(p_event.gym_id,p_event.source_id) and t.ended_at is null)
      else true end
$$;

create or replace function studio_private.comm_plan_reminders() returns integer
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
      where t.access_state='available' and t.ends_before between c.day and c.day+30 and t.starts_on<=c.day
        and (t.ends_before=c.day or (t.ends_before-c.day)=any(c.membership_days))
        and not exists(select from public.membership_assignments next_term
          where (next_term.gym_id,next_term.member_id)=(t.gym_id,t.member_id) and next_term.access_state='available' and next_term.id<>t.id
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
reset role;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;
