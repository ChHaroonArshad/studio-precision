-- Keep personal progress outside exposed API schemas and bind consent to a trainer assignment.
create table studio_private.progress_entries (
  gym_id uuid not null,
  member_id uuid not null,
  owner_id uuid not null,
  id uuid not null default gen_random_uuid(),
  kind text not null check(kind in ('measurement','goal')),
  created_at timestamptz not null default clock_timestamp(),
  primary key (gym_id,member_id,id),
  foreign key (gym_id,member_id) references public.members(gym_id,id),
  foreign key (gym_id,owner_id) references public.gym_members(gym_id,user_id)
);
create index progress_entry_list on studio_private.progress_entries (gym_id,member_id,owner_id,kind,created_at desc,id);

create table studio_private.progress_revisions (
  gym_id uuid not null,
  member_id uuid not null,
  entry_id uuid not null,
  version integer not null check(version between 1 and 10000),
  recorded_on date not null,
  value jsonb not null check(jsonb_typeof(value)='object'),
  hidden boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,member_id,entry_id,version),
  foreign key(gym_id,member_id,entry_id) references studio_private.progress_entries(gym_id,member_id,id)
);

create unique index progress_trainer_assignment_scope on public.trainer_assignments(gym_id,member_id,id);
create table studio_private.progress_sharing (
  gym_id uuid not null,
  member_id uuid not null,
  assignment_id uuid not null,
  owner_id uuid not null,
  version integer not null check(version between 1 and 10000),
  training boolean not null,
  measurements boolean not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,member_id,assignment_id,owner_id,version),
  foreign key(gym_id,member_id,assignment_id) references public.trainer_assignments(gym_id,member_id,id),
  foreign key(gym_id,owner_id) references public.gym_members(gym_id,user_id)
);

create function studio_private.progress_decimal(p_value text,p_factor numeric,p_limit numeric)
returns numeric language plpgsql immutable set search_path='' as $$
declare amount numeric;
begin
  if p_value is null or p_value='' then return null; end if;
  if p_value !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$' then raise invalid_parameter_value; end if;
  amount:=round(p_value::numeric*p_factor,3);
  if amount<=0 or amount>p_limit then raise invalid_parameter_value; end if;
  return amount;
end $$;

create function studio_private.progress_measurements(p_body jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare metric text; converted numeric; method text:=nullif(p_body->>'method','');
  result jsonb:='{}'; uses_lbs boolean:=p_body->>'weight_unit'='lb'; uses_inches boolean:=p_body->>'length_unit'='in';
begin
  if coalesce(p_body->>'weight_unit','kg') not in ('kg','lb') or coalesce(p_body->>'length_unit','cm') not in ('cm','in')
    then raise invalid_parameter_value; end if;
  foreach metric in array array['weight','height','waist','hip','chest','arm','thigh','body_fat'] loop
    converted:=case metric
      when 'weight' then studio_private.progress_decimal(p_body->>metric,case when uses_lbs then 0.45359237 else 1 end,1000)
      when 'body_fat' then studio_private.progress_decimal(p_body->>metric,1,100)
      else studio_private.progress_decimal(p_body->>metric,case when uses_inches then 2.54 else 1 end,500)
    end;
    if metric='body_fat' and converted=100 then raise invalid_parameter_value; end if;
    if converted is not null then result:=result||jsonb_build_object(metric,converted::text); end if;
  end loop;
  if result='{}'::jsonb or length(coalesce(p_body->>'notes',''))>800
    or (result?'body_fat' and (method is null or method not in ('caliper','bioimpedance','scan','other_measured')))
    or (not result?'body_fat' and method is not null) then raise invalid_parameter_value; end if;
  return result||jsonb_strip_nulls(jsonb_build_object('method',method,'notes',nullif(btrim(p_body->>'notes'),'')));
end $$;

create function studio_private.progress_goal(p_body jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare category text:=p_body->>'category'; label text:=btrim(p_body->>'title');
  unit text:=p_body->>'unit'; state text:=p_body->>'status';
  target numeric; current_value numeric; due date;
begin
  if label is null or length(label) not between 1 and 100
    or category is null or category not in ('attendance','workouts','strength','training','measurements','wellness')
    or unit is null or unit not in ('visits','sessions','kg','cm','km','minutes','days','times')
    or state is null or state not in ('active','paused','complete') then raise invalid_parameter_value; end if;
  target:=studio_private.progress_decimal(p_body->>'target',1,10000);
  current_value:=case when coalesce(p_body->>'current','') in ('','0') then 0
    else studio_private.progress_decimal(p_body->>'current',1,10000) end;
  if target is null then raise invalid_parameter_value; end if;
  due:=nullif(p_body->>'due','')::date;
  if due is not null and (not isfinite(due) or due not between date '1900-01-01' and date '9999-12-31')
    then raise invalid_parameter_value; end if;
  return jsonb_build_object('title',label,'category',category,'unit',unit,'status',state,
    'target',target::text,'current',current_value::text,'due',due);
end $$;

create table studio_private.progress_requests (
  gym_id uuid not null,
  member_id uuid not null,
  owner_id uuid not null,
  id uuid not null,
  fingerprint text not null,
  primary key(gym_id,member_id,owner_id,id),
  foreign key(gym_id,member_id) references public.members(gym_id,id),
  foreign key(gym_id,owner_id) references public.gym_members(gym_id,user_id)
);

create role studio_progress_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_progress_operator to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_progress_operator;

do $$
declare relation text;
begin
  foreach relation in array array['progress_entries','progress_revisions','progress_sharing','progress_requests'] loop
    execute format('alter table studio_private.%I enable row level security',relation);
    execute format('revoke all on table studio_private.%I from public,anon,authenticated,service_role',relation);
    execute format('create policy progress_operator on studio_private.%I to studio_progress_operator using(true) with check(true)',relation);
    execute format('grant select,insert on table studio_private.%I to studio_progress_operator',relation);
  end loop;
end $$;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_progress_operator;
revoke studio_tenant_policy_reader from current_user;
grant select(gym_id,id,user_id,status,full_name,member_number) on public.members to studio_progress_operator;
grant select(gym_id,id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_progress_operator;
grant select(gym_id,timezone) on public.gym_settings to studio_progress_operator;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_progress_operator;
create policy progress_active_members on public.members for select to studio_progress_operator
  using (studio_private.has_active_gym_access(gym_id,'member') or studio_private.has_active_gym_access(gym_id,'trainer'));
create policy progress_current_assignment on public.trainer_assignments for select to studio_progress_operator
  using (ended_at is null and (
    (studio_private.has_active_gym_access(gym_id,'trainer') and trainer_id=studio_private.request_user_id())
    or (studio_private.has_active_gym_access(gym_id,'member') and exists(
      select 1 from public.members m where (m.gym_id,m.id)=(trainer_assignments.gym_id,trainer_assignments.member_id)
        and m.user_id=studio_private.request_user_id() and m.status='active'))));
create policy progress_clock on public.gym_settings for select to studio_progress_operator
  using (studio_private.has_active_gym_access(gym_id,'member') or studio_private.has_active_gym_access(gym_id,'trainer'));
create policy progress_fence on studio_private.trainer_assignment_fences to studio_progress_operator
  using (studio_private.has_active_gym_access(gym_id,'member')) with check (studio_private.has_active_gym_access(gym_id,'member'));

create function studio_private.progress_write(p_gym uuid,p_request uuid,p_kind text,p jsonb)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); customer uuid; resource uuid; expected integer; latest integer;
  assigned uuid; day date; today date; hidden boolean; value jsonb; digest text; saved_day date;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  if p_request is null or p_kind not in ('measurement','goal','hide','share') or p_kind is null
    or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise invalid_parameter_value; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  select id into customer from public.members where gym_id=p_gym and user_id=caller and status='active';
  if customer is null then raise insufficient_privilege; end if;
  digest:=encode(sha256(convert_to(p_kind||p::text,'UTF8')),'hex');
  insert into studio_private.progress_requests(gym_id,member_id,owner_id,id,fingerprint) values(p_gym,customer,caller,p_request,digest)
    on conflict on constraint progress_requests_pkey do nothing;
  if not found then return exists(select from studio_private.progress_requests r
    where (r.gym_id,r.member_id,r.owner_id,r.id,r.fingerprint)=(p_gym,customer,caller,p_request,digest)); end if;

  expected:=(p->>'version')::integer;
  resource:=(p->>'id')::uuid;
  if p_kind='share' then
    select id into assigned from public.trainer_assignments
    where (gym_id,member_id)=(p_gym,customer) and ended_at is null;
    if assigned is null or assigned is distinct from resource then raise serialization_failure; end if;
    if jsonb_typeof(p->'training') is distinct from 'boolean' or jsonb_typeof(p->'measurements') is distinct from 'boolean'
      then raise invalid_parameter_value; end if;
    select coalesce(max(version),0) into latest from studio_private.progress_sharing
      where (gym_id,member_id,assignment_id,owner_id)=(p_gym,customer,assigned,caller);
    if expected is distinct from latest then raise serialization_failure; end if;
    insert into studio_private.progress_sharing(gym_id,member_id,assignment_id,owner_id,version,training,measurements)
      values(p_gym,customer,assigned,caller,latest+1,(p->>'training')::boolean,(p->>'measurements')::boolean);
    return true;
  end if;

  select (now() at time zone coalesce((select timezone from public.gym_settings where gym_id=p_gym),'UTC'))::date into today;
  day:=coalesce((p->>'day')::date,today);
  if not isfinite(day) or day<today-3650 or day>today then raise invalid_parameter_value; end if;
  if resource is null then
    if p_kind='hide' then raise insufficient_privilege; end if;
    insert into studio_private.progress_entries(gym_id,member_id,owner_id,kind)
      values(p_gym,customer,caller,p_kind) returning id into resource;
    latest:=0;
  else
    select r.version,r.recorded_on,r.hidden into latest,saved_day,hidden
    from studio_private.progress_entries e join studio_private.progress_revisions r
      on (e.gym_id,e.member_id,e.id)=(r.gym_id,r.member_id,r.entry_id)
    where (e.gym_id,e.member_id,e.owner_id,e.id)=(p_gym,customer,caller,resource) and (e.kind=p_kind or p_kind='hide')
    order by r.version desc limit 1;
    if latest is null or hidden then raise insufficient_privilege; end if;
  end if;
  if expected is distinct from latest then raise serialization_failure; end if;
  value:=case p_kind when 'hide' then '{}'::jsonb
    when 'measurement' then studio_private.progress_measurements(p) else studio_private.progress_goal(p) end;
  insert into studio_private.progress_revisions(gym_id,member_id,entry_id,version,recorded_on,value,hidden)
    values(p_gym,customer,resource,latest+1,case when p_kind='hide' then saved_day else day end,value,p_kind='hide');
  return true;
end $$;

grant select(gym_id,member_id,attendance_date) on public.attendance to studio_progress_operator;
grant select(gym_id,id,member_id,completed_at,prescription) on public.workout_assignments to studio_progress_operator;
grant select(gym_id,workout_id,position,weight_kg) on public.workout_set_logs to studio_progress_operator;
grant select(gym_id,member_id,id,day) on studio_private.nutrition_diary to studio_progress_operator;
grant select(gym_id,entry_id,version,voided) on studio_private.nutrition_diary_revisions to studio_progress_operator;
create index progress_completed_workouts on public.workout_assignments(gym_id,member_id,completed_at)
  where completed_at is not null;

create function studio_private.progress_training_allowed(p_gym uuid,p_member uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.members m where (m.gym_id,m.id)=(p_gym,p_member) and m.status='active' and (
    (studio_private.has_active_gym_access(p_gym,'member') and m.user_id=studio_private.request_user_id())
    or (studio_private.has_active_gym_access(p_gym,'trainer') and exists(
      select from public.trainer_assignments a cross join lateral (
        select s.training from studio_private.progress_sharing s
        where (s.gym_id,s.member_id,s.assignment_id,s.owner_id)=(a.gym_id,a.member_id,a.id,m.user_id)
        order by s.version desc limit 1
      ) permission
      where (a.gym_id,a.member_id,a.trainer_id)=(p_gym,p_member,studio_private.request_user_id()) and a.ended_at is null and permission.training
    ))))
$$;
create policy progress_attendance on public.attendance for select to studio_progress_operator
  using(studio_private.progress_training_allowed(gym_id,member_id));
create policy progress_workout on public.workout_assignments for select to studio_progress_operator
  using(studio_private.progress_training_allowed(gym_id,member_id));
create policy progress_weight on public.workout_set_logs for select to studio_progress_operator using(exists(
  select from public.workout_assignments w where (w.gym_id,w.id)=(workout_set_logs.gym_id,workout_set_logs.workout_id)));
create policy progress_nutrition_days on studio_private.nutrition_diary for select to studio_progress_operator using(exists(
  select from public.members m where (m.gym_id,m.id)=(nutrition_diary.gym_id,nutrition_diary.member_id)
    and m.status='active' and m.user_id=studio_private.request_user_id()
    and studio_private.has_active_gym_access(m.gym_id,'member')));
create policy progress_nutrition_latest on studio_private.nutrition_diary_revisions for select to studio_progress_operator using(exists(
  select from studio_private.nutrition_diary d where (d.gym_id,d.id)=(nutrition_diary_revisions.gym_id,nutrition_diary_revisions.entry_id)));

create function studio_private.progress_board(p_gym uuid,p_role text,p_member uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); customer uuid; subject_owner uuid; coach_assignment uuid; zone text; today date;
  sharing jsonb; roster jsonb:='[]'; records jsonb:='[]'; training jsonb; strength jsonb:='[]'; nutrition_days integer;
  allows_training boolean; allows_measurements boolean;
begin
  if p_role is null or p_role not in ('member','trainer') or not studio_private.has_active_gym_access(p_gym,p_role) then
    raise insufficient_privilege; end if;
  if p_offset is null or p_offset not between 0 and 2400 then raise invalid_parameter_value; end if;
  select coalesce((select timezone from public.gym_settings where gym_id=p_gym),'UTC') into zone;
  today:=(now() at time zone zone)::date;
  if p_role='member' then
    select id into customer from public.members where gym_id=p_gym and user_id=caller and status='active';
    subject_owner:=caller;
  else
    select coalesce(jsonb_agg(to_jsonb(f) order by f.full_name,f.id),'[]') into roster from (
      select m.id,m.full_name,m.member_number from public.members m join public.trainer_assignments a
        on (m.gym_id,m.id)=(a.gym_id,a.member_id)
      where m.gym_id=p_gym and m.status='active' and a.trainer_id=caller and a.ended_at is null
      order by m.full_name,m.id limit 150
    ) f;
    select m.id,m.user_id into customer,subject_owner from public.members m join public.trainer_assignments a
      on (m.gym_id,m.id)=(a.gym_id,a.member_id)
    where (m.gym_id,m.id)=(p_gym,p_member) and m.status='active' and a.trainer_id=caller and a.ended_at is null;
  end if;
  if customer is null then return jsonb_build_object('member',null,'roster',roster,'today',today); end if;
  select id into coach_assignment from public.trainer_assignments where (gym_id,member_id)=(p_gym,customer) and ended_at is null;
  select jsonb_build_object('id',coach_assignment,'training',coalesce(s.training,false),
    'measurements',coalesce(s.measurements,false),'version',coalesce(s.version,0)) into sharing
  from (select 1) seed left join lateral (
    select ps.training,ps.measurements,ps.version from studio_private.progress_sharing ps
      where (ps.gym_id,ps.member_id,ps.assignment_id,ps.owner_id)=(p_gym,customer,coach_assignment,subject_owner)
      order by ps.version desc limit 1
  ) s on true;
  allows_training:=p_role='member' or (sharing->>'training')::boolean;
  allows_measurements:=p_role='member' or (sharing->>'measurements')::boolean;
  select coalesce(jsonb_agg(to_jsonb(f) order by f.recorded_on desc,f.id),'[]') into records from (
    select e.id,e.kind,r.recorded_on,r.version,case when p_role='member' then r.value else r.value-'notes' end as value,
      case when p_role='member' and e.kind='goal' then (
        select coalesce(jsonb_agg(to_jsonb(h) order by h.version desc),'[]') from (
          select v.version,v.recorded_on,v.value->>'status' as status,v.value->>'current' as current,
            v.value->>'target' as target,v.value->>'unit' as unit
          from studio_private.progress_revisions v where (v.gym_id,v.member_id,v.entry_id)=(e.gym_id,e.member_id,e.id)
            and not v.hidden order by v.version desc limit 20
        ) h
      ) else '[]'::jsonb end as history
    from studio_private.progress_entries e cross join lateral (
      select version,recorded_on,value,hidden from studio_private.progress_revisions r
      where (r.gym_id,r.member_id,r.entry_id)=(e.gym_id,e.member_id,e.id) order by version desc limit 1
    ) r where (e.gym_id,e.member_id,e.owner_id)=(p_gym,customer,subject_owner) and not r.hidden
      and (allows_measurements and e.kind='measurement' or p_role='member' and e.kind='goal')
    order by r.recorded_on desc,e.id offset p_offset limit 13
  ) f;
  if allows_training then
    select coalesce(jsonb_agg(to_jsonb(f) order by f.day),'[]') into training
    from (
      select dates.day,coalesce(visits.total,0) as attendance,coalesce(completions.total,0) as workouts
      from (select today-n as day from generate_series(0,27) n) dates
      left join (select a.attendance_date as day,count(*) as total from public.attendance a
        where (a.gym_id,a.member_id)=(p_gym,customer) and a.attendance_date between today-27 and today group by 1) visits using(day)
      left join (select (w.completed_at at time zone zone)::date as day,count(*) as total from public.workout_assignments w
        where (w.gym_id,w.member_id)=(p_gym,customer) and w.completed_at>=((today-27)::timestamp at time zone zone)
          and w.completed_at<((today+1)::timestamp at time zone zone) group by 1) completions using(day)
    ) f;
    select coalesce(jsonb_agg(to_jsonb(f) order by f.day,f.exercise),'[]') into strength from (
      select (w.completed_at at time zone zone)::date as day,w.prescription->(s.position-1)->>'name' as exercise,max(s.weight_kg)::text as kg
      from public.workout_assignments w join public.workout_set_logs s on (s.gym_id,s.workout_id)=(w.gym_id,w.id)
      where (w.gym_id,w.member_id)=(p_gym,customer) and w.completed_at >= ((today-27)::timestamp at time zone zone)
        and s.weight_kg is not null and w.prescription->(s.position-1)->>'name' is not null
      group by 1,2 order by 1 desc,2 limit 120
    ) f;
  end if;
  if p_role='member' then
    select count(distinct d.day)::integer into nutrition_days
    from studio_private.nutrition_diary d cross join lateral (
      select voided from studio_private.nutrition_diary_revisions r where (r.gym_id,r.entry_id)=(d.gym_id,d.id)
      order by version desc limit 1
    ) x where (d.gym_id,d.member_id)=(p_gym,customer) and d.day between today-27 and today and not x.voided;
  end if;
  return jsonb_build_object('member',customer,'roster',roster,'today',today,'sharing',sharing,'records',records,
    'training',training,'strength',strength,'nutrition_days',nutrition_days);
end $$;

grant create on schema studio_private to studio_progress_operator;
do $$
declare routine record;
begin
  for routine in select p.proname,p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='studio_private' and p.proname in (
      'progress_decimal','progress_measurements','progress_goal','progress_write','progress_training_allowed','progress_board'
    )
  loop
    execute 'revoke all on function '||routine.signature||' from public,anon,authenticated,service_role';
    if routine.proname in ('progress_board','progress_write') then
      execute 'grant execute on function '||routine.signature||' to authenticated';
    end if;
    execute 'alter function '||routine.signature||' owner to studio_progress_operator';
  end loop;
end $$;
revoke create on schema studio_private from studio_progress_operator;
revoke studio_progress_operator from current_user;

create function public.member_progress_board(p_gym uuid,p_role text,p_member uuid,p_offset integer)
returns jsonb language sql stable set search_path='' as $$
  select studio_private.progress_board($1,$2,$3,$4)
$$;
create function public.member_progress_write(p_gym uuid,p_request uuid,p_kind text,p jsonb)
returns boolean language sql volatile set search_path='' as $$
  select studio_private.progress_write($1,$2,$3,$4)
$$;
revoke all on function public.member_progress_board(uuid,text,uuid,integer),
  public.member_progress_write(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.member_progress_board(uuid,text,uuid,integer),
  public.member_progress_write(uuid,uuid,text,jsonb) to authenticated;
