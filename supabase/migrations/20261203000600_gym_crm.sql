create table studio_private.crm_leads (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  name text not null check(length(btrim(name)) between 1 and 120),
  email text check(length(email)<=254 and email=lower(email) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  phone text check(phone ~ '^\+[1-9][0-9]{6,14}$'),
  source text not null check(source in ('walk_in','website','referral','event','other')),
  interests text not null default '' check(length(interests)<=500),
  stage text not null default 'new' check(stage in ('new','contacted','trial_scheduled','trial_completed','converted','lost')),
  staff_id uuid,
  converted_member uuid,
  revision integer not null default 1 check(revision>0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key(gym_id,staff_id) references public.gym_members(gym_id,user_id),
  foreign key(gym_id,converted_member) references public.members(gym_id,id),
  unique(gym_id,id), unique(gym_id,converted_member),
  check((stage='converted')=(converted_member is not null))
);
create index crm_leads_pipeline on studio_private.crm_leads(gym_id,stage,updated_at desc,id);
create index crm_leads_recent on studio_private.crm_leads(gym_id,updated_at desc,id);
create index crm_leads_email on studio_private.crm_leads(gym_id,email) where email is not null;
create index crm_leads_phone on studio_private.crm_leads(gym_id,phone) where phone is not null;

create table studio_private.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  lead_id uuid not null,
  due_on date not null,
  summary text not null check(length(btrim(summary)) between 1 and 200),
  staff_id uuid,
  state text not null default 'open' check(state in ('open','done','cancelled')),
  reminded_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  foreign key(gym_id,lead_id) references studio_private.crm_leads(gym_id,id),
  foreign key(gym_id,staff_id) references public.gym_members(gym_id,user_id),
  check((state='open')=(closed_at is null))
);
create index crm_tasks_due on studio_private.crm_tasks(gym_id,due_on,id) where state='open';
create index crm_tasks_history on studio_private.crm_tasks(gym_id,lead_id,created_at desc,id);

create table studio_private.crm_trials (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  lead_id uuid not null,
  visit_at timestamptz not null,
  timezone text not null,
  status text not null default 'scheduled' check(status in ('scheduled','checked_in','completed','no_show','cancelled')),
  check_in_at timestamptz,
  closed_at timestamptz,
  foreign key(gym_id,lead_id) references studio_private.crm_leads(gym_id,id),
  check((status in ('checked_in','completed'))=(check_in_at is not null)),
  check((status in ('completed','no_show','cancelled'))=(closed_at is not null))
);
create unique index crm_one_open_trial on studio_private.crm_trials(gym_id,lead_id) where status in ('scheduled','checked_in');
create index crm_trial_history on studio_private.crm_trials(gym_id,lead_id,visit_at desc,id);

create table studio_private.crm_programs (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id),
  title text not null check(length(btrim(title)) between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  unique(gym_id,id)
);
create unique index crm_program_title on studio_private.crm_programs(gym_id,lower(title));

create table studio_private.crm_codes (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  program_id uuid not null,
  member_id uuid not null,
  code text not null check(code ~ '^[A-F0-9]{16}$'),
  created_at timestamptz not null default clock_timestamp(),
  unique(gym_id,id), unique(gym_id,code), unique(gym_id,program_id,member_id),
  foreign key(gym_id,program_id) references studio_private.crm_programs(gym_id,id),
  foreign key(gym_id,member_id) references public.members(gym_id,id)
);

create table studio_private.crm_referrals (
  lead_id uuid primary key,
  gym_id uuid not null,
  code_id uuid not null,
  state text not null default 'attributed' check(state in ('attributed','pending','approved','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  attributed_at timestamptz not null default clock_timestamp(),
  unique(gym_id,lead_id),
  foreign key(gym_id,lead_id) references studio_private.crm_leads(gym_id,id),
  foreign key(gym_id,code_id) references studio_private.crm_codes(gym_id,id),
  foreign key(gym_id,reviewed_by) references public.gym_members(gym_id,user_id),
  check((state in ('approved','rejected'))=(reviewed_at is not null and reviewed_by is not null))
);
create index crm_referrals_review on studio_private.crm_referrals(gym_id,state,attributed_at desc,lead_id);

create table studio_private.crm_points (
  gym_id uuid not null,
  lead_id uuid not null,
  member_id uuid not null,
  rule text not null check(rule='approved_referral_v1'),
  points smallint not null check(points=1),
  awarded_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,lead_id),
  foreign key(gym_id,lead_id) references studio_private.crm_referrals(gym_id,lead_id),
  foreign key(gym_id,member_id) references public.members(gym_id,id)
);
create index crm_points_member on studio_private.crm_points(gym_id,member_id);

create table studio_private.crm_activity (
  id bigint generated always as identity primary key,
  gym_id uuid not null,
  lead_id uuid,
  actor uuid not null,
  request_id uuid not null,
  kind text not null,
  request_hash bytea not null,
  result uuid,
  note text check(length(note)<=2000),
  occurred_at timestamptz not null default clock_timestamp(),
  unique(gym_id,actor,request_id),
  foreign key(gym_id,lead_id) references studio_private.crm_leads(gym_id,id),
  foreign key(gym_id,actor) references public.gym_members(gym_id,user_id)
);
create index crm_activity_timeline on studio_private.crm_activity(gym_id,lead_id,id desc);

create role studio_crm_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_crm_operator to current_user with inherit false,set true;
grant usage on schema studio_private,public to studio_crm_operator;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_crm_operator;
revoke studio_tenant_policy_reader from current_user;
grant execute on function studio_private.class_wall_instants(timestamp,text) to studio_crm_operator;

do $$
declare relation text;
begin
  foreach relation in array array['crm_leads','crm_tasks','crm_trials','crm_programs','crm_codes','crm_referrals','crm_points','crm_activity'] loop
    execute format('alter table studio_private.%I enable row level security',relation);
    execute format('revoke all on studio_private.%I from public,anon,authenticated,service_role',relation);
    execute format('grant select,insert on studio_private.%I to studio_crm_operator',relation);
    execute format('create policy crm_operator on studio_private.%I to studio_crm_operator using(true) with check(true)',relation);
  end loop;
end $$;
grant update(name,email,phone,source,interests,stage,staff_id,converted_member,revision,updated_at) on studio_private.crm_leads to studio_crm_operator;
grant update(state,closed_at,reminded_at) on studio_private.crm_tasks to studio_crm_operator;
grant update(status,check_in_at,closed_at) on studio_private.crm_trials to studio_crm_operator;
grant update(active) on studio_private.crm_programs to studio_crm_operator;
grant update(state,reviewed_by,reviewed_at) on studio_private.crm_referrals to studio_crm_operator;

grant select(gym_id,id,full_name,member_number,status),insert(gym_id,full_name,member_number) on public.members to studio_crm_operator;
grant select(gym_id,user_id,status,role) on public.gym_members to studio_crm_operator;
grant select(id,full_name) on public.profiles to studio_crm_operator;
grant select(gym_id,timezone) on public.gym_settings to studio_crm_operator;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_crm_operator;
create policy crm_member_read on public.members for select to studio_crm_operator using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy crm_member_walk_in on public.members for insert to studio_crm_operator
  with check(user_id is null and status='active' and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy crm_staff_read on public.gym_members for select to studio_crm_operator using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy crm_staff_names on public.profiles for select to studio_crm_operator using(
  exists(select from public.gym_members gm where gm.user_id=profiles.id and gm.role in ('gym_admin','trainer')));
create policy crm_local_zone on public.gym_settings for select to studio_crm_operator using(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy crm_tenant_fence on studio_private.trainer_assignment_fences to studio_crm_operator using(true) with check(true);

alter table studio_private.communication_events drop constraint communication_events_kind_check;
alter table studio_private.communication_events add constraint communication_events_kind_check check(kind in (
  'membership_expiring','membership_expired','workout_assigned','booking_confirmed','class_cancelled','class_rescheduled',
  'class_reminder','payment_recorded','payment_settled','payment_reversed','billing_due','trainer_assigned','trainer_ended',
  'class_waitlist_offer','crm_follow_up'
));
grant select(gym_id,recipient,channel,category,enabled) on studio_private.communication_preferences to studio_crm_operator;
grant insert(gym_id,recipient,recipient_role,kind,source_id,occurrence,source_time,expires_at,visible)
  on studio_private.communication_events to studio_crm_operator;
create policy crm_inbox_preference on studio_private.communication_preferences for select to studio_crm_operator
  using(channel='in_app' and category='service' and studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy crm_inbox_reminder on studio_private.communication_events for insert to studio_crm_operator
  with check(kind='crm_follow_up' and recipient_role='gym_admin' and member_id is null
    and studio_private.has_active_gym_access(gym_id,'gym_admin'));

create function studio_private.crm_write(p_gym uuid,p_lead uuid,p_revision integer,p_request uuid,p_kind text,p jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  caller uuid:=studio_private.request_user_id(); allowed text[]; signature bytea; previous record;
  lead studio_private.crm_leads%rowtype; zone text; today date; moment timestamptz;
  result_id uuid; selected_lead uuid:=p_lead; subject uuid; target uuid; code_owner uuid; staff uuid;
  name_input text; mail text; telephone text; source_input text; interests_input text; note_input text;
  desired text; reference text; due date; wall timestamp; visits timestamptz[]; visit timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_request is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>14000 then raise invalid_parameter_value; end if;
  allowed:=case p_kind
    when 'lead_create' then array['name','email','phone','source','interests','staff','note','code']
    when 'lead_edit' then array['name','email','phone','source','interests','staff']
    when 'lead_stage' then array['stage'] when 'lead_note' then array['note']
    when 'task_create' then array['summary','day','staff']
    when 'task_close' then array['id','state'] when 'task_remind' then array['id']
    when 'trial_schedule' then array['start','occurrence'] when 'trial_transition' then array['id','state']
    when 'convert' then array['mode','number','confirm_name']
    when 'program_create' then array['title'] when 'program_state' then array['id','state']
    when 'code_create' then array['id','number'] when 'refer' then array['code']
    when 'review' then array['decision','note'] end;
  if allowed is null or exists(select from jsonb_each(p) j where not j.key=any(allowed) or jsonb_typeof(j.value)<>'string')
    then raise invalid_parameter_value; end if;
  if (p_lead is null) is distinct from (p_kind in ('lead_create','program_create','program_state','code_create'))
    then raise invalid_parameter_value; end if;
  signature:=sha256(convert_to(jsonb_build_array(p_kind,p_lead,p_revision,p)::text,'UTF8'));
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym) on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select a.request_hash,a.result into previous from studio_private.crm_activity a
    where (a.gym_id,a.actor,a.request_id)=(p_gym,caller,p_request);
  if found then
    if previous.request_hash<>signature then return jsonb_build_object('status','stale'); end if;
    return jsonb_build_object('status','saved','id',previous.result);
  end if;
  select s.timezone into zone from public.gym_settings s where s.gym_id=p_gym;
  moment:=clock_timestamp();
  today:=(moment at time zone zone)::date;
  if p_lead is not null then
    select l.* into lead from studio_private.crm_leads l where (l.gym_id,l.id)=(p_gym,p_lead);
    if not found then raise insufficient_privilege; end if;
    if p_kind='convert' and lead.converted_member is not null then
      return jsonb_build_object('status','already_converted','id',lead.converted_member);
    end if;
    if p_revision is distinct from lead.revision then return jsonb_build_object('status','stale'); end if;
    if lead.stage in ('lost','converted') and p_kind not in ('lead_note','lead_stage','review')
      then return jsonb_build_object('status','closed'); end if;
  end if;
  if p_kind in ('lead_create','lead_edit','task_create') then
    staff:=nullif(p->>'staff','')::uuid;
    if staff is not null and not exists(select from public.gym_members gm
      where (gm.gym_id,gm.user_id,gm.status)=(p_gym,staff,'active') and gm.role in ('gym_admin','trainer')) then
      return jsonb_build_object('status','staff_unavailable');
    end if;
  end if;
  note_input:=nullif(btrim(p->>'note'),'');
  if length(note_input)>2000 then raise invalid_parameter_value; end if;
  if p_kind in ('lead_create','lead_edit') then
    name_input:=nullif(btrim(p->>'name'),''); mail:=nullif(lower(btrim(p->>'email')),'');
    telephone:=nullif(btrim(p->>'phone'),''); source_input:=p->>'source'; interests_input:=coalesce(btrim(p->>'interests'),'');
    if name_input is null or length(name_input)>120 or source_input is null or
      source_input not in ('walk_in','website','referral','event','other') or length(interests_input)>500 or
      (mail is not null and (length(mail)>254 or mail !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) or
      (telephone is not null and telephone !~ '^\+[1-9][0-9]{6,14}$') then raise invalid_parameter_value; end if;
  end if;

  case p_kind
    when 'lead_create' then
      reference:=nullif(upper(btrim(p->>'code')),'');
      if reference is not null then
        select c.id,m.id into subject,code_owner from studio_private.crm_codes c
          join studio_private.crm_programs g on (g.gym_id,g.id)=(c.gym_id,c.program_id)
          join public.members m on (m.gym_id,m.id)=(c.gym_id,c.member_id)
          where (c.gym_id,c.code,g.active,m.status)=(p_gym,reference,true,'active') and lower(m.full_name)<>lower(name_input);
        if not found then return jsonb_build_object('status','referral_invalid'); end if;
      end if;
      insert into studio_private.crm_leads(gym_id,name,email,phone,source,interests,staff_id)
        values(p_gym,name_input,mail,telephone,source_input,interests_input,staff) returning id into selected_lead;
      if subject is not null then
        insert into studio_private.crm_referrals(gym_id,lead_id,code_id) values(p_gym,selected_lead,subject);
      end if;
      result_id:=selected_lead;
    when 'lead_edit' then
      update studio_private.crm_leads set name=name_input,email=mail,phone=telephone,source=source_input,interests=interests_input,staff_id=staff
        where (gym_id,id)=(p_gym,p_lead);
    when 'lead_stage' then
      desired:=p->>'stage';
      if not coalesce((lead.stage='new' and desired in ('contacted','lost'))
        or (lead.stage in ('contacted','trial_completed') and desired='lost')
        or (lead.stage='lost' and desired='contacted'),false) then return jsonb_build_object('status','invalid_transition'); end if;
      update studio_private.crm_leads set stage=desired where (gym_id,id)=(p_gym,p_lead);
    when 'lead_note' then
      if note_input is null then raise invalid_parameter_value; end if;
    when 'task_create' then
      if zone is null then return jsonb_build_object('status','settings_required'); end if;
      if coalesce(p->>'day','') !~ '^\d{4}-\d{2}-\d{2}$' then raise invalid_parameter_value; end if;
      due:=(p->>'day')::date;
      if due not between today and today+365 or coalesce(length(btrim(p->>'summary')),0) not between 1 and 200
        then raise invalid_parameter_value; end if;
      if (select count(*) from studio_private.crm_tasks t where (t.gym_id,t.lead_id,t.state)=(p_gym,p_lead,'open'))>=10
        then return jsonb_build_object('status','task_limit'); end if;
      insert into studio_private.crm_tasks(gym_id,lead_id,due_on,summary,staff_id)
        values(p_gym,p_lead,due,btrim(p->>'summary'),staff) returning id into result_id;
    when 'task_close' then
      desired:=p->>'state';
      if desired is null or desired not in ('done','cancelled') then raise invalid_parameter_value; end if;
      update studio_private.crm_tasks set state=desired,closed_at=moment
        where (gym_id,lead_id,id,state)=(p_gym,p_lead,(p->>'id')::uuid,'open') returning id into result_id;
      if not found then return jsonb_build_object('status','stale'); end if;
    when 'task_remind' then
      if zone is null then return jsonb_build_object('status','settings_required'); end if;
      select t.id,t.staff_id into subject,target from studio_private.crm_tasks t
        where (t.gym_id,t.lead_id,t.id,t.state)=(p_gym,p_lead,(p->>'id')::uuid,'open') and t.due_on<=today;
      if not found then return jsonb_build_object('status','not_due'); end if;
      if exists(select from studio_private.crm_tasks t where t.id=subject and t.reminded_at is not null)
        then return jsonb_build_object('status','already_reminded'); end if;
      if not exists(select from public.gym_members gm
        where (gm.gym_id,gm.user_id,gm.role,gm.status)=(p_gym,target,'gym_admin','active')) then target:=caller; end if;
      if exists(select from studio_private.communication_preferences pr where
        (pr.gym_id,pr.recipient,pr.channel,pr.category,pr.enabled)=(p_gym,target,'in_app','service',false)) then
        return jsonb_build_object('status','reminder_disabled');
      end if;
      insert into studio_private.communication_events(gym_id,recipient,recipient_role,kind,source_id,occurrence,source_time,expires_at,visible)
        values(p_gym,target,'gym_admin','crm_follow_up',subject,'due',moment,moment+interval '14 days',true) on conflict do nothing;
      if not found then return jsonb_build_object('status','already_reminded'); end if;
      update studio_private.crm_tasks set reminded_at=moment where (gym_id,lead_id,id)=(p_gym,p_lead,subject);
      result_id:=subject;
    when 'trial_schedule' then
      if zone is null then return jsonb_build_object('status','settings_required'); end if;
      if lead.stage not in ('new','contacted','trial_completed') then return jsonb_build_object('status','invalid_transition'); end if;
      if coalesce(p->>'start','') !~ '^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$'
        or coalesce(p->>'occurrence','') not in ('','earlier','later') then raise invalid_parameter_value; end if;
      wall:=(p->>'start')::timestamp;
      if wall::date not between today and today+365 then return jsonb_build_object('status','invalid_time'); end if;
      visits:=studio_private.class_wall_instants(wall,zone);
      if cardinality(visits)=0 then return jsonb_build_object('status','invalid_time'); end if;
      if cardinality(visits)>1 and coalesce(p->>'occurrence','')='' then return jsonb_build_object('status','ambiguous_time'); end if;
      visit:=visits[case when p->>'occurrence'='later' then cardinality(visits) else 1 end];
      if visit<=moment then return jsonb_build_object('status','invalid_time'); end if;
      insert into studio_private.crm_trials(gym_id,lead_id,visit_at,timezone) values(p_gym,p_lead,visit,zone) returning id into result_id;
      update studio_private.crm_leads set stage='trial_scheduled' where (gym_id,id)=(p_gym,p_lead);
    when 'trial_transition' then
      desired:=p->>'state';
      if desired is null or desired not in ('checked_in','completed','no_show','cancelled') then raise invalid_parameter_value; end if;
      update studio_private.crm_trials t set status=desired,
        check_in_at=case when desired='checked_in' then moment else t.check_in_at end,
        closed_at=case when desired='checked_in' then null else moment end
      where (t.gym_id,t.lead_id,t.id)=(p_gym,p_lead,(p->>'id')::uuid) and (
        (t.status='checked_in' and desired='completed') or (t.status='scheduled' and (
        desired='cancelled' or desired='no_show' and moment>=t.visit_at or desired='checked_in'
          and (moment at time zone t.timezone)::date=(t.visit_at at time zone t.timezone)::date
          and moment>=t.visit_at-interval '2 hours')))
      returning t.id into result_id;
      if not found then return jsonb_build_object('status','invalid_transition'); end if;
      if desired<>'checked_in' then update studio_private.crm_leads set stage=case when desired='completed' then 'trial_completed' else 'contacted' end
        where (gym_id,id)=(p_gym,p_lead); end if;
    when 'convert' then
      if lead.stage='trial_scheduled' then return jsonb_build_object('status','invalid_transition'); end if;
      desired:=p->>'mode'; reference:=nullif(upper(btrim(p->>'number')),'');
      if desired is null or desired not in ('existing','walk_in') or reference is null or length(reference)>60 then raise invalid_parameter_value; end if;
      select c.member_id into code_owner from studio_private.crm_referrals r
        join studio_private.crm_codes c on (c.gym_id,c.id)=(r.gym_id,r.code_id) where (r.gym_id,r.lead_id)=(p_gym,p_lead);
      if exists(select from studio_private.crm_leads l where l.gym_id=p_gym and l.converted_member is not null
        and (l.email=lead.email or l.phone=lead.phone)) then return jsonb_build_object('status','duplicate'); end if;
      if desired='existing' then
        select m.id into result_id from public.members m where (m.gym_id,upper(m.member_number),m.status)=(p_gym,reference,'active')
          and (select count(*) from public.members x where (x.gym_id,upper(x.member_number))=(p_gym,reference))=1;
        if not found then return jsonb_build_object('status','member_unavailable'); end if;
        if result_id=code_owner then return jsonb_build_object('status','self_referral'); end if;
        if exists(select from studio_private.crm_leads l where (l.gym_id,l.converted_member)=(p_gym,result_id))
          then return jsonb_build_object('status','duplicate'); end if;
      else
        if exists(select from public.members m where (m.gym_id,upper(m.member_number))=(p_gym,reference))
          then return jsonb_build_object('status','duplicate'); end if;
        if exists(select from public.members m where m.gym_id=p_gym and lower(m.full_name)=lower(lead.name))
          and coalesce(p->>'confirm_name','')<>'yes' then return jsonb_build_object('status','confirm_duplicate'); end if;
        if exists(select from public.members m where (m.gym_id,m.id)=(p_gym,code_owner) and lower(m.full_name)=lower(lead.name))
          then return jsonb_build_object('status','self_referral'); end if;
        insert into public.members(gym_id,full_name,member_number) values(p_gym,lead.name,reference) returning id into result_id;
      end if;
      update studio_private.crm_leads set stage='converted',converted_member=result_id where (gym_id,id)=(p_gym,p_lead);
      update studio_private.crm_referrals set state='pending' where (gym_id,lead_id,state)=(p_gym,p_lead,'attributed');
    when 'program_create' then
      if coalesce(length(btrim(p->>'title')),0) not between 1 and 100 then raise invalid_parameter_value; end if;
      insert into studio_private.crm_programs(gym_id,title) values(p_gym,btrim(p->>'title')) returning id into result_id;
    when 'program_state' then
      desired:=p->>'state';
      if coalesce(desired,'') not in ('active','inactive') then raise invalid_parameter_value; end if;
      update studio_private.crm_programs set active=(desired='active') where (gym_id,id)=(p_gym,(p->>'id')::uuid) returning id into result_id;
      if not found then raise insufficient_privilege; end if;
    when 'code_create' then
      subject:=(p->>'id')::uuid; reference:=upper(btrim(p->>'number'));
      select m.id into target from public.members m where (m.gym_id,upper(m.member_number),m.status)=(p_gym,reference,'active')
        and (select count(*) from public.members x where (x.gym_id,upper(x.member_number))=(p_gym,reference))=1;
      if not found or not exists(select from studio_private.crm_programs g where (g.gym_id,g.id,g.active)=(p_gym,subject,true))
        then return jsonb_build_object('status','referral_invalid'); end if;
      select c.id into result_id from studio_private.crm_codes c where (c.gym_id,c.program_id,c.member_id)=(p_gym,subject,target);
      if not found then
        insert into studio_private.crm_codes(gym_id,program_id,member_id,code)
          values(p_gym,subject,target,upper(substr(replace(gen_random_uuid()::text,'-',''),17,16))) returning id into result_id;
      end if;
    when 'refer' then
      reference:=upper(btrim(p->>'code'));
      select c.id into subject from studio_private.crm_codes c
        join studio_private.crm_programs g on (g.gym_id,g.id)=(c.gym_id,c.program_id)
        join public.members m on (m.gym_id,m.id)=(c.gym_id,c.member_id)
        where (c.gym_id,c.code,g.active,m.status)=(p_gym,reference,true,'active') and lower(m.full_name)<>lower(lead.name);
      if not found then return jsonb_build_object('status','referral_invalid'); end if;
      if exists(select from studio_private.crm_referrals r where (r.gym_id,r.lead_id)=(p_gym,p_lead)) then return jsonb_build_object('status','duplicate'); end if;
      insert into studio_private.crm_referrals(gym_id,lead_id,code_id) values(p_gym,p_lead,subject);
    when 'review' then
      desired:=p->>'decision';
      if lead.stage<>'converted' or desired is null or desired not in ('approved','rejected') or note_input is null
        then return jsonb_build_object('status','invalid_transition'); end if;
      select c.member_id into code_owner from studio_private.crm_referrals r
        join studio_private.crm_codes c on (c.gym_id,c.id)=(r.gym_id,r.code_id) where (r.gym_id,r.lead_id,r.state)=(p_gym,p_lead,'pending');
      if not found then return jsonb_build_object('status','stale'); end if;
      if desired='approved' and (code_owner=lead.converted_member or not exists(select from public.members m where (m.gym_id,m.id,m.status)=(p_gym,code_owner,'active')))
        then return jsonb_build_object('status','referral_invalid'); end if;
      update studio_private.crm_referrals set state=desired,reviewed_by=caller,reviewed_at=moment where (gym_id,lead_id)=(p_gym,p_lead);
      if desired='approved' then insert into studio_private.crm_points(gym_id,lead_id,member_id,rule,points)
        values(p_gym,p_lead,code_owner,'approved_referral_v1',1); end if;
  end case;
  if selected_lead is not null and p_kind in ('lead_stage','convert') and (desired='lost' or p_kind='convert') then
    update studio_private.crm_tasks set state='cancelled',closed_at=moment where (gym_id,lead_id,state)=(p_gym,selected_lead,'open');
  end if;
  if p_lead is not null then
    update studio_private.crm_leads set revision=revision+1,updated_at=moment where (gym_id,id)=(p_gym,p_lead);
  end if;
  if p_kind in ('lead_stage','trial_transition','task_close','program_state') then note_input:=desired; end if;
  insert into studio_private.crm_activity(gym_id,lead_id,actor,request_id,kind,request_hash,result,note)
    values(p_gym,selected_lead,caller,p_request,p_kind,signature,result_id,note_input);
  return jsonb_build_object('status','saved','id',result_id);
exception when unique_violation then
  return jsonb_build_object('status','duplicate');
end $$;

create function studio_private.crm_board(p_gym uuid,p_view text,p_lead uuid,p_search text,p_stage text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare zone text; today date; staff jsonb; result jsonb; item studio_private.crm_leads%rowtype; metrics jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_view is null or p_view not in ('pipeline','detail','followups','referrals','programs','codes') or p_offset is null
    or p_offset not between 0 and 12000 or length(coalesce(p_search,''))>100
    or (p_view='detail') is distinct from (p_lead is not null) then raise invalid_parameter_value; end if;
  select s.timezone into zone from public.gym_settings s where s.gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  if p_view in ('pipeline','detail') then
    select coalesce(jsonb_agg(to_jsonb(s) order by s.name,s.id),'[]') into staff from (
      select gm.user_id id,p.full_name name,gm.role from public.gym_members gm join public.profiles p on p.id=gm.user_id
      where (gm.gym_id,gm.status)=(p_gym,'active') and gm.role in ('gym_admin','trainer')
      order by p.full_name,gm.user_id limit 200
    ) s;
  end if;
  case p_view
    when 'pipeline' then
      if coalesce(p_stage,'') not in ('','new','contacted','trial_scheduled','trial_completed','converted','lost') then raise invalid_parameter_value; end if;
      select jsonb_build_object('leads',count(*),'converted',count(*) filter(where l.stage='converted'),
        'trial_completed',count(*) filter(where t.completed),'trial_converted',count(*) filter(where t.completed and l.stage='converted'),
        'due',(select count(*) from studio_private.crm_tasks f where f.gym_id=p_gym and f.state='open' and f.due_on<=today)) into metrics
      from studio_private.crm_leads l left join lateral (
        select exists(select from studio_private.crm_trials v where (v.gym_id,v.lead_id,v.status)=(p_gym,l.id,'completed')) completed
      ) t on true where l.gym_id=p_gym;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc,r.id),'[]') into result from (
        select l.id,l.name,l.stage,l.source,l.updated_at,(select min(f.due_on) from studio_private.crm_tasks f
          where (f.gym_id,f.lead_id,f.state)=(p_gym,l.id,'open')) next_due
        from studio_private.crm_leads l where l.gym_id=p_gym and (coalesce(p_stage,'')='' or l.stage=p_stage)
          and (coalesce(p_search,'')='' or strpos(lower(l.name),lower(p_search))>0)
        order by l.updated_at desc,l.id limit 13 offset p_offset
      ) r;
    when 'detail' then
      select l.* into item from studio_private.crm_leads l where (l.gym_id,l.id)=(p_gym,p_lead);
      if not found then return null; end if;
      result:=jsonb_build_object('lead',to_jsonb(item)-'gym_id',
        'converted_number',(select m.member_number from public.members m where (m.gym_id,m.id)=(p_gym,item.converted_member)),
        'similar_leads',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select l.id,l.name,l.stage
          from studio_private.crm_leads l where l.gym_id=p_gym and l.id<>p_lead
            and (l.email=item.email or l.phone=item.phone or lower(l.name)=lower(item.name))
          order by l.updated_at desc,l.id limit 6) x),
        'similar_members',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select m.id,m.full_name,m.member_number,m.status
          from public.members m where m.gym_id=p_gym and lower(m.full_name)=lower(item.name)
          order by m.member_number,m.id limit 6) x),
        'activity',(select coalesce(jsonb_agg(to_jsonb(x)-'id' order by x.id desc),'[]') from (
          select a.id::text id_str,a.id,a.kind,a.note,a.occurred_at,p.full_name actor from studio_private.crm_activity a
          left join public.profiles p on p.id=a.actor where (a.gym_id,a.lead_id)=(p_gym,p_lead)
          order by a.id desc limit 13 offset p_offset) x),
        'tasks',(select coalesce(jsonb_agg(to_jsonb(x) order by (x.state<>'open'),x.due_on,x.id),'[]') from (
          select f.id,f.due_on,f.summary,f.state,f.reminded_at,p.full_name staff_name from studio_private.crm_tasks f
          left join public.profiles p on p.id=f.staff_id where (f.gym_id,f.lead_id)=(p_gym,p_lead)
          order by (f.state<>'open'),f.due_on,f.id limit 20) x),
        'trials',(select coalesce(jsonb_agg(to_jsonb(x) order by x.visit_at desc,x.id),'[]') from (
          select v.id,v.visit_at,v.timezone,v.status,v.check_in_at from studio_private.crm_trials v
          where (v.gym_id,v.lead_id)=(p_gym,p_lead) order by v.visit_at desc,v.id limit 12) x),
        'referral',(select jsonb_build_object('state',r.state,'program',g.title,'code',c.code,'referrer',m.full_name,
          'points',coalesce(b.points,0),'reviewed_at',r.reviewed_at) from studio_private.crm_referrals r
          join studio_private.crm_codes c on (c.gym_id,c.id)=(r.gym_id,r.code_id)
          join studio_private.crm_programs g on (g.gym_id,g.id)=(c.gym_id,c.program_id)
          join public.members m on (m.gym_id,m.id)=(c.gym_id,c.member_id)
          left join studio_private.crm_points b on (b.gym_id,b.lead_id)=(r.gym_id,r.lead_id) where (r.gym_id,r.lead_id)=(p_gym,p_lead)));
    when 'followups' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.due_on,x.id),'[]') into result from (
        select f.id,f.lead_id,l.name,l.revision,f.due_on,f.summary,f.state,f.reminded_at,p.full_name staff_name
        from studio_private.crm_tasks f join studio_private.crm_leads l on (l.gym_id,l.id)=(f.gym_id,f.lead_id)
        left join public.profiles p on p.id=f.staff_id
        where (f.gym_id,f.state)=(p_gym,'open') and (coalesce(p_stage,'')<>'due' or f.due_on<=today)
          and (coalesce(p_search,'')='' or strpos(lower(l.name),lower(p_search))>0)
        order by f.due_on,f.id limit 13 offset p_offset
      ) x;
    when 'programs' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.active desc,x.title,x.id),'[]') into result from (
        select g.id,g.title,g.active from studio_private.crm_programs g where g.gym_id=p_gym
          and (coalesce(p_search,'')='' or strpos(lower(g.title),lower(p_search))>0)
        order by g.active desc,g.title,g.id limit 13 offset p_offset
      ) x;
    when 'codes' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]') into result from (
        select c.id,c.code,c.created_at,g.title,m.full_name,m.member_number, g.active and m.status='active' active,
          (select coalesce(sum(b.points),0) from studio_private.crm_points b join studio_private.crm_referrals r
            on (b.gym_id,b.lead_id)=(r.gym_id,r.lead_id) where (r.gym_id,r.code_id)=(p_gym,c.id)) points
        from studio_private.crm_codes c join studio_private.crm_programs g on (g.gym_id,g.id)=(c.gym_id,c.program_id)
        join public.members m on (m.gym_id,m.id)=(c.gym_id,c.member_id)
        where c.gym_id=p_gym and (coalesce(p_search,'')='' or strpos(lower(concat_ws(' ',c.code,m.full_name,m.member_number)),lower(p_search))>0)
        order by c.created_at desc,c.id limit 13 offset p_offset
      ) x;
    when 'referrals' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.attributed_at desc,x.lead_id),'[]') into result from (
        select r.lead_id,r.state,r.attributed_at,l.name,l.revision,m.full_name referrer,g.title,coalesce(b.points,0) points
        from studio_private.crm_referrals r join studio_private.crm_leads l on (l.gym_id,l.id)=(r.gym_id,r.lead_id)
        join studio_private.crm_codes c on (c.gym_id,c.id)=(r.gym_id,r.code_id)
        join studio_private.crm_programs g on (g.gym_id,g.id)=(c.gym_id,c.program_id)
        join public.members m on (m.gym_id,m.id)=(c.gym_id,c.member_id)
        left join studio_private.crm_points b on (b.gym_id,b.lead_id)=(r.gym_id,r.lead_id)
        where r.gym_id=p_gym and (coalesce(p_stage,'')='' or r.state=p_stage)
          and (coalesce(p_search,'')='' or strpos(lower(l.name),lower(p_search))>0)
        order by r.attributed_at desc,r.lead_id limit 13 offset p_offset
      ) x;
  end case;
  return jsonb_build_object('timezone',zone,'today',today,'staff',coalesce(staff,'[]'),'metrics',metrics,'data',result);
end $$;

grant create on schema studio_private to studio_crm_operator;
revoke all on function studio_private.crm_board(uuid,text,uuid,text,text,integer),
  studio_private.crm_write(uuid,uuid,integer,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function studio_private.crm_board(uuid,text,uuid,text,text,integer),
  studio_private.crm_write(uuid,uuid,integer,uuid,text,jsonb) to authenticated;
alter function studio_private.crm_board(uuid,text,uuid,text,text,integer) owner to studio_crm_operator;
alter function studio_private.crm_write(uuid,uuid,integer,uuid,text,jsonb) owner to studio_crm_operator;
revoke create on schema studio_private from studio_crm_operator;
revoke studio_crm_operator from current_user;

create function public.crm_board(p_gym uuid,p_view text,p_lead uuid,p_search text,p_stage text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.crm_board($1,$2,$3,$4,$5,$6)
$$;
create function public.crm_write(p_gym uuid,p_lead uuid,p_revision integer,p_request uuid,p_kind text,p jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select studio_private.crm_write($1,$2,$3,$4,$5,$6)
$$;
revoke all on function public.crm_board(uuid,text,uuid,text,text,integer),public.crm_write(uuid,uuid,integer,uuid,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.crm_board(uuid,text,uuid,text,text,integer),public.crm_write(uuid,uuid,integer,uuid,text,jsonb) to authenticated;
