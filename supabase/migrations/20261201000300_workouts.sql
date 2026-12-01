create table public.exercises (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  instructions text not null check (char_length(btrim(instructions)) between 1 and 3000),
  muscle_group text not null check (char_length(btrim(muscle_group)) between 1 and 80),
  equipment text not null check (char_length(btrim(equipment)) between 1 and 100),
  kind text not null check (kind in ('reps','timed')),
  image_ref text check (image_ref in ('studio-floor')),
  video_id text check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  unique (gym_id,id)
);
create unique index exercises_gym_name on public.exercises (gym_id,lower(btrim(name)));

create table public.workout_templates (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null,
  author_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  notes text not null check (char_length(notes) <= 2000),
  revision integer not null default 1 check (revision > 0),
  unique (gym_id,id),
  foreign key (gym_id,author_id) references public.gym_members(gym_id,user_id) on delete restrict
);
create unique index workout_templates_gym_name on public.workout_templates(gym_id,lower(btrim(name)));

create table public.workout_template_items (
  gym_id uuid not null,
  template_id uuid not null,
  position integer not null check (position between 1 and 20),
  exercise_id uuid not null,
  sets integer not null check (sets between 1 and 20),
  target integer not null check (target between 1 and 3600),
  weight_kg numeric check (weight_kg between 0 and 9999.99 and scale(weight_kg)<=2),
  rest_seconds integer not null check (rest_seconds between 0 and 3600),
  notes text not null check (char_length(notes)<=1000),
  primary key (gym_id,template_id,position),
  foreign key (gym_id,template_id) references public.workout_templates(gym_id,id) on delete restrict,
  foreign key (gym_id,exercise_id) references public.exercises(gym_id,id) on delete restrict
);
create index workout_template_items_exercise on public.workout_template_items(gym_id,exercise_id);

create table public.workout_assignments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  template_id uuid not null,
  template_revision integer not null check (template_revision > 0),
  request_id uuid not null,
  replaces_id uuid,
  scheduled_on date not null check (scheduled_on between date '0001-01-01' and date '9999-12-31'),
  timezone text not null,
  title text not null,
  notes text not null,
  prescription jsonb not null check (jsonb_typeof(prescription)='array' and jsonb_array_length(prescription) between 1 and 20),
  assigned_at timestamptz not null default pg_catalog.clock_timestamp(),
  ended_at timestamptz,
  completed_at timestamptz,
  unique (gym_id,id),
  unique (gym_id,member_id,id),
  unique (gym_id,member_id,request_id),
  unique (gym_id,member_id,replaces_id),
  check (ended_at is null or completed_at is null),
  check (ended_at is null or ended_at >= assigned_at),
  check (completed_at is null or completed_at >= assigned_at),
  foreign key (gym_id,member_id) references public.members(gym_id,id) on delete restrict,
  foreign key (gym_id,template_id) references public.workout_templates(gym_id,id) on delete restrict,
  foreign key (gym_id,member_id,replaces_id) references public.workout_assignments(gym_id,member_id,id) on delete restrict
);
create unique index workouts_one_open_day on public.workout_assignments(gym_id,member_id,scheduled_on)
  where ended_at is null and completed_at is null;
create index workout_assignments_history on public.workout_assignments(gym_id,scheduled_on desc,id);
create index workout_assignments_member_history on public.workout_assignments(gym_id,member_id,scheduled_on desc,id);
create index workout_assignments_template on public.workout_assignments(gym_id,template_id);

create table public.workout_set_logs (
  gym_id uuid not null,
  workout_id uuid not null,
  position integer not null check (position between 1 and 20),
  set_number integer not null check (set_number between 1 and 20),
  performed integer not null check (performed between 1 and 3600),
  weight_kg numeric check (weight_kg between 0 and 9999.99 and scale(weight_kg)<=2),
  logged_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (gym_id,workout_id,position,set_number),
  foreign key (gym_id,workout_id) references public.workout_assignments(gym_id,id) on delete restrict
);

create role studio_workout_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_workout_operator to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_workout_operator;
grant execute on function studio_private.request_user_id() to studio_workout_operator;
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_workout_operator;
revoke studio_tenant_policy_reader from current_user;

grant select (gym_id,id,user_id,status) on public.members to studio_workout_operator;
grant select (gym_id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_workout_operator;
grant select (gym_id,timezone) on public.gym_settings to studio_workout_operator;
grant select (gym_id), insert (gym_id), update (gym_id) on studio_private.trainer_assignment_fences to studio_workout_operator;
create policy workout_scope_member on public.members for select to studio_workout_operator using (
  studio_private.has_active_gym_access(gym_id,'gym_admin') or (status='active' and (
    studio_private.has_active_gym_access(gym_id,'trainer') or
    (studio_private.has_active_gym_access(gym_id,'member') and user_id=(select studio_private.request_user_id())))));
create policy workout_scope_trainer on public.trainer_assignments for select to studio_workout_operator using (
  ended_at is null and trainer_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_scope_clock on public.gym_settings for select to studio_workout_operator
  using (studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_fence on studio_private.trainer_assignment_fences for all to studio_workout_operator
  using (studio_private.has_active_gym_access(gym_id)) with check (studio_private.has_active_gym_access(gym_id));

create function studio_private.workout_scope(p_gym uuid,p_member uuid,p_role text) returns boolean
language sql stable security definer set search_path = '' as $sql$
  select studio_private.has_active_gym_access(p_gym,p_role) and exists (
    select 1 from public.members m where m.gym_id=p_gym and m.id=p_member and case p_role
      when 'gym_admin' then true
      when 'member' then m.status='active' and m.user_id=(select studio_private.request_user_id())
      when 'trainer' then m.status='active' and exists (select 1 from public.trainer_assignments a
        where a.gym_id=m.gym_id and a.member_id=m.id and a.ended_at is null
          and a.trainer_id=(select studio_private.request_user_id()))
      else false end);
$sql$;

alter table public.exercises enable row level security;
alter table public.workout_templates enable row level security;
alter table public.workout_template_items enable row level security;
alter table public.workout_assignments enable row level security;
alter table public.workout_set_logs enable row level security;
revoke all on public.exercises,public.workout_templates,public.workout_template_items,public.workout_assignments,public.workout_set_logs
  from public,anon,authenticated,service_role;
grant select (id,gym_id,name,instructions,muscle_group,equipment,kind,image_ref,video_id) on public.exercises to authenticated,studio_workout_operator;
grant insert (gym_id,name,instructions,muscle_group,equipment,kind,image_ref,video_id) on public.exercises to studio_workout_operator;
grant select (id,gym_id,author_id,name,notes,revision) on public.workout_templates to authenticated,studio_workout_operator;
grant insert (gym_id,author_id,name,notes),update (name,notes,revision) on public.workout_templates to studio_workout_operator;
grant select (gym_id,template_id,position,exercise_id,sets,target,weight_kg,rest_seconds,notes) on public.workout_template_items to authenticated,studio_workout_operator;
grant insert (gym_id,template_id,position,exercise_id,sets,target,weight_kg,rest_seconds,notes),delete on public.workout_template_items to studio_workout_operator;
grant select (id,gym_id,member_id,template_id,template_revision,replaces_id,scheduled_on,timezone,title,notes,prescription,assigned_at,ended_at,completed_at)
  on public.workout_assignments to authenticated,studio_workout_operator;
grant select (request_id),insert (gym_id,member_id,template_id,template_revision,request_id,replaces_id,scheduled_on,timezone,title,notes,prescription),
  update (ended_at,completed_at) on public.workout_assignments to studio_workout_operator;
grant select (gym_id,workout_id,position,set_number,performed,weight_kg,logged_at) on public.workout_set_logs to authenticated,studio_workout_operator;
grant insert (gym_id,workout_id,position,set_number,performed,weight_kg) on public.workout_set_logs to studio_workout_operator;

create policy workout_exercise_read on public.exercises for select to authenticated,studio_workout_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin') or studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_exercise_create on public.exercises for insert to studio_workout_operator
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin') or studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_template_read on public.workout_templates for select to authenticated,studio_workout_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin') or studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_template_create on public.workout_templates for insert to studio_workout_operator
  with check (studio_private.has_active_gym_access(gym_id,'trainer') and author_id=(select studio_private.request_user_id()));
create policy workout_template_edit on public.workout_templates for update to studio_workout_operator
  using (studio_private.has_active_gym_access(gym_id,'trainer') and author_id=(select studio_private.request_user_id()))
  with check (studio_private.has_active_gym_access(gym_id,'trainer') and author_id=(select studio_private.request_user_id()));
create policy workout_items_read on public.workout_template_items for select to authenticated,studio_workout_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin') or studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_items_create on public.workout_template_items for insert to studio_workout_operator with check (
  studio_private.has_active_gym_access(gym_id,'trainer') and exists (select 1 from public.workout_templates t
    where t.gym_id=workout_template_items.gym_id and t.id=workout_template_items.template_id and t.author_id=(select studio_private.request_user_id())));
create policy workout_items_remove on public.workout_template_items for delete to studio_workout_operator using (
  studio_private.has_active_gym_access(gym_id,'trainer') and exists (select 1 from public.workout_templates t
    where t.gym_id=workout_template_items.gym_id and t.id=workout_template_items.template_id and t.author_id=(select studio_private.request_user_id())));
create policy workout_assignment_read on public.workout_assignments for select to authenticated,studio_workout_operator using (
  studio_private.workout_scope(gym_id,member_id,'gym_admin') or studio_private.workout_scope(gym_id,member_id,'trainer')
  or studio_private.workout_scope(gym_id,member_id,'member'));
create policy workout_assignment_create on public.workout_assignments for insert to studio_workout_operator
  with check (studio_private.workout_scope(gym_id,member_id,'trainer') and ended_at is null and completed_at is null);
create policy workout_assignment_finish on public.workout_assignments for update to studio_workout_operator using (
  ended_at is null and completed_at is null and (studio_private.workout_scope(gym_id,member_id,'gym_admin')
  or studio_private.workout_scope(gym_id,member_id,'trainer') or studio_private.workout_scope(gym_id,member_id,'member')))
  with check ((ended_at is not null and (studio_private.workout_scope(gym_id,member_id,'gym_admin')
    or studio_private.workout_scope(gym_id,member_id,'trainer'))) or
    (completed_at is not null and studio_private.workout_scope(gym_id,member_id,'member')));
create policy workout_log_read on public.workout_set_logs for select to authenticated,studio_workout_operator using (
  exists (select 1 from public.workout_assignments a where a.gym_id=workout_set_logs.gym_id and a.id=workout_set_logs.workout_id));
create policy workout_log_create on public.workout_set_logs for insert to studio_workout_operator with check (
  exists (select 1 from public.workout_assignments a where a.gym_id=workout_set_logs.gym_id and a.id=workout_set_logs.workout_id
    and a.ended_at is null and a.completed_at is null and studio_private.workout_scope(a.gym_id,a.member_id,'member')));

create function studio_private.workout_lock(p_gym uuid) returns void
language sql volatile security invoker set search_path = '' as $sql$
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
  on conflict (gym_id) do update set gym_id=excluded.gym_id;
$sql$;

create function studio_private.save_exercise(p_gym uuid,p_name text,p_instructions text,p_muscle text,p_equipment text,
  p_kind text,p_image text,p_video text) returns text
language plpgsql volatile security definer set search_path = '' as $sql$
begin
  if not (studio_private.has_active_gym_access(p_gym,'trainer') or studio_private.has_active_gym_access(p_gym,'gym_admin'))
    then raise exception 'Exercise access denied' using errcode='42501'; end if;
  insert into public.exercises(gym_id,name,instructions,muscle_group,equipment,kind,image_ref,video_id)
  values(p_gym,btrim(p_name),btrim(p_instructions),btrim(p_muscle),btrim(p_equipment),p_kind,p_image,p_video);
  return 'saved';
end;
$sql$;

create function studio_private.save_workout_template(p_gym uuid,p_template uuid,p_revision integer,p_name text,p_notes text,p_items jsonb)
returns text language plpgsql volatile security definer set search_path = '' as $sql$
declare selected_id uuid; expected_count integer; inserted_count integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'trainer') then raise exception 'Trainer access required' using errcode='42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Invalid template items' using errcode='22023'; end if;
  expected_count:=jsonb_array_length(p_items);
  if expected_count not between 1 and 20 then raise exception 'Invalid template length' using errcode='22023'; end if;
  if p_template is null then
    insert into public.workout_templates(gym_id,author_id,name,notes) values(p_gym,studio_private.request_user_id(),btrim(p_name),btrim(p_notes))
      returning id into selected_id;
  else
    update public.workout_templates set name=btrim(p_name),notes=btrim(p_notes),revision=revision+1
    where gym_id=p_gym and id=p_template and revision=p_revision and author_id=studio_private.request_user_id()
    returning id into selected_id;
    if not found then return 'conflict'; end if;
    delete from public.workout_template_items where gym_id=p_gym and template_id=selected_id;
  end if;
  insert into public.workout_template_items(gym_id,template_id,position,exercise_id,sets,target,weight_kg,rest_seconds,notes)
  select p_gym,selected_id,item.ordinality::int,ex.id,(item.value->>'sets')::int,(item.value->>'target')::int,
    (item.value->>'weight_kg')::numeric,(item.value->>'rest_seconds')::int,btrim(item.value->>'notes')
  from jsonb_array_elements(p_items) with ordinality as item(value,ordinality)
  join public.exercises ex on ex.gym_id=p_gym and ex.id=(item.value->>'exercise_id')::uuid
  where ex.kind='timed' or (item.value->>'target')::int<=999;
  get diagnostics inserted_count=row_count;
  if inserted_count<>expected_count then raise exception 'Invalid exercise prescription' using errcode='22023'; end if;
  return 'saved';
end;
$sql$;

create function studio_private.schedule_workout(p_gym uuid,p_member uuid,p_template uuid,p_revision integer,p_date date,p_replaces uuid,p_request uuid)
returns text language plpgsql volatile security definer set search_path = '' as $sql$
declare plan_name text; plan_notes text; entries jsonb; zone text; existing public.workout_assignments%rowtype;
begin
  if not studio_private.workout_scope(p_gym,p_member,'trainer') then raise exception 'Assignment access denied' using errcode='42501'; end if;
  perform studio_private.workout_lock(p_gym);
  if not studio_private.workout_scope(p_gym,p_member,'trainer') then raise exception 'Assignment access denied' using errcode='42501'; end if;
  select a.template_id,a.template_revision,a.scheduled_on,a.replaces_id into existing.template_id,existing.template_revision,existing.scheduled_on,existing.replaces_id
    from public.workout_assignments a where a.gym_id=p_gym and a.member_id=p_member and a.request_id=p_request;
  if found then
    if existing.template_id=p_template and existing.template_revision=p_revision and existing.scheduled_on=p_date
      and existing.replaces_id is not distinct from p_replaces then return 'unchanged'; end if;
    return 'conflict';
  end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'timezone_required'; end if;
  if p_date is null or p_date<(statement_timestamp() at time zone zone)::date then return 'invalid_date'; end if;
  -- Read the name and ordered prescription in one MVCC snapshot of the selected revision.
  select t.name,t.notes,jsonb_agg(jsonb_build_object('position',i.position,'name',e.name,'kind',e.kind,
    'instructions',e.instructions,'muscle_group',e.muscle_group,'equipment',e.equipment,'image_ref',e.image_ref,'video_id',e.video_id,
    'sets',i.sets,'target',i.target,'weight_kg',i.weight_kg::text,'rest_seconds',i.rest_seconds,'notes',i.notes) order by i.position)
  into plan_name,plan_notes,entries from public.workout_templates t
  join public.workout_template_items i on i.gym_id=t.gym_id and i.template_id=t.id
  join public.exercises e on e.gym_id=i.gym_id and e.id=i.exercise_id
  where t.gym_id=p_gym and t.id=p_template and t.revision=p_revision group by t.name,t.notes;
  if entries is null then return 'stale_template'; end if;
  if p_replaces is not null then
    update public.workout_assignments set ended_at=greatest(clock_timestamp(),assigned_at)
    where gym_id=p_gym and member_id=p_member and id=p_replaces and ended_at is null and completed_at is null;
    if not found then return 'conflict'; end if;
  end if;
  insert into public.workout_assignments(gym_id,member_id,template_id,template_revision,request_id,replaces_id,scheduled_on,timezone,title,notes,prescription)
  values(p_gym,p_member,p_template,p_revision,p_request,p_replaces,p_date,zone,plan_name,plan_notes,entries);
  return 'scheduled';
end;
$sql$;

create function studio_private.end_workout(p_gym uuid,p_workout uuid) returns text
language plpgsql volatile security definer set search_path = '' as $sql$
declare customer uuid;
begin
  if not (studio_private.has_active_gym_access(p_gym,'trainer') or studio_private.has_active_gym_access(p_gym,'gym_admin'))
    then raise exception 'Workout access denied' using errcode='42501'; end if;
  perform studio_private.workout_lock(p_gym);
  select member_id into customer from public.workout_assignments where gym_id=p_gym and id=p_workout;
  if not (studio_private.workout_scope(p_gym,customer,'trainer') or studio_private.workout_scope(p_gym,customer,'gym_admin'))
    then raise exception 'Workout access denied' using errcode='42501'; end if;
  update public.workout_assignments set ended_at=greatest(clock_timestamp(),assigned_at)
  where gym_id=p_gym and id=p_workout and ended_at is null and completed_at is null;
  return case when found then 'ended' else 'conflict' end;
end;
$sql$;

create function studio_private.log_workout(p_gym uuid,p_workout uuid,p_position integer,p_set integer,p_performed integer,p_weight numeric,
  p_complete boolean) returns text language plpgsql volatile security definer set search_path = '' as $sql$
declare workout record; entry jsonb; recorded record; target_sets integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise exception 'Member access required' using errcode='42501'; end if;
  perform studio_private.workout_lock(p_gym);
  select member_id,scheduled_on,timezone,prescription,assigned_at,ended_at,completed_at into workout
    from public.workout_assignments where gym_id=p_gym and id=p_workout;
  if not found or not studio_private.workout_scope(p_gym,workout.member_id,'member')
    then raise exception 'Workout access denied' using errcode='42501'; end if;
  if workout.ended_at is not null then return 'closed'; end if;
  if workout.scheduled_on>(statement_timestamp() at time zone workout.timezone)::date then return 'upcoming'; end if;
  if p_complete is true then
    if p_position is not null or p_set is not null or p_performed is not null or p_weight is not null
      then raise exception 'Invalid completion payload' using errcode='22023'; end if;
    if workout.completed_at is not null then return 'unchanged'; end if;
    select sum((i->>'sets')::int) into target_sets from jsonb_array_elements(workout.prescription) i;
    if (select count(*) from public.workout_set_logs where gym_id=p_gym and workout_id=p_workout)<>target_sets then return 'sets_remaining'; end if;
    update public.workout_assignments set completed_at=greatest(clock_timestamp(),assigned_at)
    where gym_id=p_gym and id=p_workout and ended_at is null and completed_at is null;
    return case when found then 'completed' else 'conflict' end;
  end if;
  if workout.completed_at is not null then return 'closed'; end if;
  if p_position is null or p_position not between 1 and jsonb_array_length(workout.prescription) then return 'invalid_set'; end if;
  entry:=workout.prescription->(p_position-1);
  if p_set is null or p_set not between 1 and (entry->>'sets')::int or p_performed is null
    or p_performed not between 1 and (case when entry->>'kind'='reps' then 999 else 3600 end) then return 'invalid_set'; end if;
  select performed,weight_kg into recorded from public.workout_set_logs where gym_id=p_gym and workout_id=p_workout and position=p_position and set_number=p_set;
  if found then
    if recorded.performed=p_performed and recorded.weight_kg is not distinct from p_weight then return 'unchanged'; end if;
    return 'conflict';
  end if;
  insert into public.workout_set_logs(gym_id,workout_id,position,set_number,performed,weight_kg) values(p_gym,p_workout,p_position,p_set,p_performed,p_weight);
  return 'logged';
end;
$sql$;

revoke all on function studio_private.workout_scope(uuid,uuid,text),studio_private.workout_lock(uuid),
  studio_private.save_exercise(uuid,text,text,text,text,text,text,text),studio_private.save_workout_template(uuid,uuid,integer,text,text,jsonb),
  studio_private.schedule_workout(uuid,uuid,uuid,integer,date,uuid,uuid),studio_private.end_workout(uuid,uuid),
  studio_private.log_workout(uuid,uuid,integer,integer,integer,numeric,boolean) from public,anon,authenticated,service_role;
grant execute on function studio_private.workout_scope(uuid,uuid,text),studio_private.save_exercise(uuid,text,text,text,text,text,text,text),
  studio_private.save_workout_template(uuid,uuid,integer,text,text,jsonb),studio_private.schedule_workout(uuid,uuid,uuid,integer,date,uuid,uuid),
  studio_private.end_workout(uuid,uuid),studio_private.log_workout(uuid,uuid,integer,integer,integer,numeric,boolean) to authenticated;
grant create on schema studio_private to studio_workout_operator;
alter function studio_private.workout_scope(uuid,uuid,text) owner to studio_workout_operator;
alter function studio_private.workout_lock(uuid) owner to studio_workout_operator;
alter function studio_private.save_exercise(uuid,text,text,text,text,text,text,text) owner to studio_workout_operator;
alter function studio_private.save_workout_template(uuid,uuid,integer,text,text,jsonb) owner to studio_workout_operator;
alter function studio_private.schedule_workout(uuid,uuid,uuid,integer,date,uuid,uuid) owner to studio_workout_operator;
alter function studio_private.end_workout(uuid,uuid) owner to studio_workout_operator;
alter function studio_private.log_workout(uuid,uuid,integer,integer,integer,numeric,boolean) owner to studio_workout_operator;
revoke create on schema studio_private from studio_workout_operator;
revoke studio_workout_operator from current_user;

do $verify$
begin
  if not pg_catalog.has_schema_privilege('studio_workout_operator','public','USAGE')
    or not pg_catalog.has_schema_privilege('studio_workout_operator','studio_private','USAGE')
    or pg_catalog.has_schema_privilege('studio_workout_operator','public','CREATE')
    or pg_catalog.has_schema_privilege('studio_workout_operator','studio_private','CREATE')
    or not pg_catalog.has_function_privilege('studio_workout_operator','studio_private.request_user_id()','EXECUTE')
    or not pg_catalog.has_function_privilege('studio_workout_operator','studio_private.has_active_gym_access(uuid,text)','EXECUTE') then
    raise exception 'Unexpected workout operator privileges' using errcode='42501';
  end if;
end;
$verify$;

create function public.save_exercise(p_gym uuid,p_name text,p_instructions text,p_muscle text,p_equipment text,p_kind text,p_image text,p_video text)
returns text language sql volatile security invoker set search_path = '' as $sql$ select studio_private.save_exercise($1,$2,$3,$4,$5,$6,$7,$8); $sql$;
create function public.save_workout_template(p_gym uuid,p_template uuid,p_revision integer,p_name text,p_notes text,p_items jsonb)
returns text language sql volatile security invoker set search_path = '' as $sql$ select studio_private.save_workout_template($1,$2,$3,$4,$5,$6); $sql$;
create function public.schedule_workout(p_gym uuid,p_member uuid,p_template uuid,p_revision integer,p_date date,p_replaces uuid,p_request uuid)
returns text language sql volatile security invoker set search_path = '' as $sql$ select studio_private.schedule_workout($1,$2,$3,$4,$5,$6,$7); $sql$;
create function public.end_workout(p_gym uuid,p_workout uuid)
returns text language sql volatile security invoker set search_path = '' as $sql$ select studio_private.end_workout($1,$2); $sql$;
create function public.log_workout(p_gym uuid,p_workout uuid,p_position integer,p_set integer,p_performed integer,p_weight numeric,p_complete boolean)
returns text language sql volatile security invoker set search_path = '' as $sql$ select studio_private.log_workout($1,$2,$3,$4,$5,$6,$7); $sql$;
revoke all on function public.save_exercise(uuid,text,text,text,text,text,text,text),public.save_workout_template(uuid,uuid,integer,text,text,jsonb),
  public.schedule_workout(uuid,uuid,uuid,integer,date,uuid,uuid),public.end_workout(uuid,uuid),
  public.log_workout(uuid,uuid,integer,integer,integer,numeric,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_exercise(uuid,text,text,text,text,text,text,text),public.save_workout_template(uuid,uuid,integer,text,text,jsonb),
  public.schedule_workout(uuid,uuid,uuid,integer,date,uuid,uuid),public.end_workout(uuid,uuid),
  public.log_workout(uuid,uuid,integer,integer,integer,numeric,boolean) to authenticated;
