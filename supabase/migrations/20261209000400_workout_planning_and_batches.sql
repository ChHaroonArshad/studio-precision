-- New fields are nullable so legacy prescriptions retain their original meaning.
alter table public.workout_templates
  add column training_goal text check (char_length(training_goal) between 1 and 300),
  add column plan_weeks smallint check (plan_weeks between 1 and 104),
  add column schedule_notes text check (char_length(schedule_notes) between 1 and 300);
alter table public.workout_assignments
  add column ends_on date check (ends_on>=scheduled_on and ends_on<=date '9999-12-31'),
  add column training_goal text check (char_length(training_goal) between 1 and 300),
  add column plan_weeks smallint check (plan_weeks between 1 and 104),
  add column schedule_notes text check (char_length(schedule_notes) between 1 and 300);

grant select (training_goal,plan_weeks,schedule_notes) on public.workout_templates to authenticated,studio_workout_operator;
grant insert (training_goal,plan_weeks,schedule_notes),update (training_goal,plan_weeks,schedule_notes)
  on public.workout_templates to studio_workout_operator;
grant select (ends_on,training_goal,plan_weeks,schedule_notes) on public.workout_assignments to authenticated,studio_workout_operator;
grant insert (ends_on,training_goal,plan_weeks,schedule_notes) on public.workout_assignments to studio_workout_operator;

create table studio_private.workout_assignment_batches (
  gym_id uuid not null references public.gyms(id) on delete restrict,
  request_id uuid not null,
  actor_id uuid not null,
  payload jsonb not null,
  primary key(gym_id,request_id),
  foreign key(gym_id,actor_id) references public.gym_members(gym_id,user_id) on delete restrict
);
alter table studio_private.workout_assignment_batches enable row level security;
revoke all on studio_private.workout_assignment_batches from public,anon,authenticated,service_role;
grant select(gym_id,request_id,payload),insert(gym_id,request_id,actor_id,payload)
  on studio_private.workout_assignment_batches to studio_workout_operator;
create policy workout_batch_read on studio_private.workout_assignment_batches for select to studio_workout_operator
  using (actor_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id,'trainer'));
create policy workout_batch_create on studio_private.workout_assignment_batches for insert to studio_workout_operator
  with check (actor_id=(select studio_private.request_user_id()) and studio_private.has_active_gym_access(gym_id,'trainer'));

grant studio_workout_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_workout_operator;
set local role studio_workout_operator;
create function studio_private.save_workout_template_metadata(p_gym uuid,p_template uuid,p_revision integer,p_name text,p_notes text,p_items jsonb,p_goal text,p_weeks integer,p_schedule text)
returns text language plpgsql volatile security definer set search_path = '' as $sql$
declare selected_id uuid; expected_count integer; inserted_count integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'trainer') then raise exception 'Trainer access required' using errcode='42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Invalid template items' using errcode='22023'; end if;
  expected_count:=jsonb_array_length(p_items);
  if expected_count not between 1 and 20 then raise exception 'Invalid template length' using errcode='22023'; end if;
  if p_template is null then
    insert into public.workout_templates(gym_id,author_id,name,notes,training_goal,plan_weeks,schedule_notes)
      values(p_gym,studio_private.request_user_id(),btrim(p_name),btrim(p_notes),nullif(btrim(p_goal),''),nullif(p_weeks,0),nullif(btrim(p_schedule),''))
      returning id into selected_id;
  else
    update public.workout_templates set name=btrim(p_name),notes=btrim(p_notes),revision=revision+1,
      training_goal=case when p_goal is null then training_goal else nullif(btrim(p_goal),'') end,
      plan_weeks=case when p_weeks is null then plan_weeks else nullif(p_weeks,0) end,
      schedule_notes=case when p_schedule is null then schedule_notes else nullif(btrim(p_schedule),'') end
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

create function studio_private.schedule_workout_window(p_gym uuid,p_member uuid,p_template uuid,p_revision integer,p_date date,p_replaces uuid,p_request uuid,p_through date)
returns text language plpgsql volatile security definer set search_path = '' as $sql$
declare plan_name text; plan_notes text; goal text; weeks smallint; schedule_hint text; entries jsonb; zone text; existing public.workout_assignments%rowtype;
begin
  if not studio_private.workout_scope(p_gym,p_member,'trainer') then raise exception 'Assignment access denied' using errcode='42501'; end if;
  perform studio_private.workout_lock(p_gym);
  if not studio_private.workout_scope(p_gym,p_member,'trainer') then raise exception 'Assignment access denied' using errcode='42501'; end if;
  select a.template_id,a.template_revision,a.scheduled_on,a.replaces_id,a.ends_on
    into existing.template_id,existing.template_revision,existing.scheduled_on,existing.replaces_id,existing.ends_on
    from public.workout_assignments a where a.gym_id=p_gym and a.member_id=p_member and a.request_id=p_request;
  if found then
    if existing.template_id=p_template and existing.template_revision=p_revision and existing.scheduled_on=p_date
      and existing.replaces_id is not distinct from p_replaces and existing.ends_on is not distinct from p_through then return 'unchanged'; end if;
    return 'conflict';
  end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return 'timezone_required'; end if;
  if p_date is null or p_date<(statement_timestamp() at time zone zone)::date or p_date>date '9999-12-31'
    or (p_through is not null and (p_through<p_date or p_through>date '9999-12-31')) then return 'invalid_date'; end if;
  -- Read the name and ordered prescription in one MVCC snapshot of the selected revision.
  select t.name,t.notes,t.training_goal,t.plan_weeks,t.schedule_notes,jsonb_agg(jsonb_build_object('position',i.position,'name',e.name,'kind',e.kind,
    'instructions',e.instructions,'muscle_group',e.muscle_group,'equipment',e.equipment,'image_ref',e.image_ref,'video_id',e.video_id,
    'sets',i.sets,'target',i.target,'weight_kg',i.weight_kg::text,'rest_seconds',i.rest_seconds,'notes',i.notes) order by i.position)
  into plan_name,plan_notes,goal,weeks,schedule_hint,entries from public.workout_templates t
  join public.workout_template_items i on i.gym_id=t.gym_id and i.template_id=t.id
  join public.exercises e on e.gym_id=i.gym_id and e.id=i.exercise_id
  where t.gym_id=p_gym and t.id=p_template and t.revision=p_revision group by t.name,t.notes,t.training_goal,t.plan_weeks,t.schedule_notes;
  if entries is null then return 'stale_template'; end if;
  if p_replaces is not null then
    update public.workout_assignments set ended_at=greatest(clock_timestamp(),assigned_at)
    where gym_id=p_gym and member_id=p_member and id=p_replaces and ended_at is null and completed_at is null;
    if not found then return 'conflict'; end if;
  end if;
  insert into public.workout_assignments(gym_id,member_id,template_id,template_revision,request_id,replaces_id,scheduled_on,timezone,title,notes,prescription,ends_on,training_goal,plan_weeks,schedule_notes)
  values(p_gym,p_member,p_template,p_revision,p_request,p_replaces,p_date,zone,plan_name,plan_notes,entries,p_through,goal,weeks,schedule_hint);
  return 'scheduled';
end;
$sql$;

create or replace function studio_private.save_workout_template(p_gym uuid,p_template uuid,p_revision integer,p_name text,p_notes text,p_items jsonb)
returns text language sql volatile security definer set search_path='' as $$
  select studio_private.save_workout_template_metadata($1,$2,$3,$4,$5,$6,null,null,null)
$$;

create or replace function studio_private.schedule_workout(p_gym uuid,p_member uuid,p_template uuid,p_revision integer,p_date date,p_replaces uuid,p_request uuid)
returns text language sql volatile security definer set search_path='' as $$
  select studio_private.schedule_workout_window($1,$2,$3,$4,$5,$6,$7,null)
$$;

create function studio_private.schedule_workout_batch(
  p_gym uuid,p_members uuid[],p_template uuid,p_revision integer,p_date date,p_through date,p_replaces uuid,p_request uuid
) returns text language plpgsql volatile security definer set search_path='' as $$
declare member_id uuid; members uuid[]; payload jsonb:=jsonb_build_object('template',p_template,'revision',p_revision,
  'from',p_date,'to',p_through,'replaces',p_replaces); prior jsonb; outcome text;
begin
  if not studio_private.has_active_gym_access(p_gym,'trainer') then raise insufficient_privilege; end if;
  if coalesce(cardinality(p_members),0) not between 1 and 20
    or (p_replaces is not null and cardinality(p_members)<>1)
    or array_ndims(p_members)<>1 or array_position(p_members,null::uuid) is not null
    or p_template is null or p_request is null or coalesce(p_revision,0)<1 then raise invalid_parameter_value; end if;
  if p_date is null or p_through is null or p_date>p_through or p_date<date '0001-01-01'
    or p_through>date '9999-12-31' then return 'invalid_date'; end if;
  members:=array(select distinct id from unnest(p_members) id order by id);
  if cardinality(members)<>cardinality(p_members) then raise invalid_parameter_value; end if;
  -- Use the same assignment fence as revocation, reassignment and existing scheduling.
  perform studio_private.workout_lock(p_gym);
  foreach member_id in array members loop
    if not studio_private.workout_scope(p_gym,member_id,'trainer') then raise insufficient_privilege; end if;
  end loop;
  payload:=payload||jsonb_build_object('members',members);
  select b.payload into prior from studio_private.workout_assignment_batches b where (b.gym_id,b.request_id)=(p_gym,p_request);
  if found then return case when prior=payload then 'unchanged' else 'conflict' end; end if;
  begin
    insert into studio_private.workout_assignment_batches(gym_id,request_id,actor_id,payload)
      values(p_gym,p_request,studio_private.request_user_id(),payload);
    foreach member_id in array members loop
      outcome:=studio_private.schedule_workout_window(p_gym,member_id,p_template,p_revision,p_date,p_replaces,p_request,p_through);
      if outcome<>'scheduled' then
        raise exception using errcode='P1601',message=case when outcome in ('timezone_required','invalid_date','stale_template')
          then outcome else 'conflict' end;
      end if;
    end loop;
  exception when sqlstate 'P1601' then
    -- The exception block rolls back every assignment, the request row and emitted events.
    return sqlerrm;
  end;
  return 'scheduled';
end $$;

revoke all on function studio_private.save_workout_template_metadata(uuid,uuid,integer,text,text,jsonb,text,integer,text),
  studio_private.schedule_workout_window(uuid,uuid,uuid,integer,date,uuid,uuid,date),
  studio_private.schedule_workout_batch(uuid,uuid[],uuid,integer,date,date,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.save_workout_template_metadata(uuid,uuid,integer,text,text,jsonb,text,integer,text),
  studio_private.schedule_workout_batch(uuid,uuid[],uuid,integer,date,date,uuid,uuid) to authenticated;
reset role;
revoke create on schema studio_private from studio_workout_operator;
revoke studio_workout_operator from current_user;

create function public.save_workout_template_metadata(
  p_gym uuid,p_template uuid,p_revision integer,p_name text,p_notes text,p_items jsonb,p_goal text,p_weeks integer,p_schedule text
) returns text language sql volatile security invoker set search_path='' as $$
  select studio_private.save_workout_template_metadata($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;
create function public.schedule_workout_batch(
  p_gym uuid,p_members uuid[],p_template uuid,p_revision integer,p_date date,p_through date,p_replaces uuid,p_request uuid
) returns text language sql volatile security invoker set search_path='' as $$
  select studio_private.schedule_workout_batch($1,$2,$3,$4,$5,$6,$7,$8)
$$;
revoke all on function public.save_workout_template_metadata(uuid,uuid,integer,text,text,jsonb,text,integer,text),
  public.schedule_workout_batch(uuid,uuid[],uuid,integer,date,date,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.save_workout_template_metadata(uuid,uuid,integer,text,text,jsonb,text,integer,text),
  public.schedule_workout_batch(uuid,uuid[],uuid,integer,date,date,uuid,uuid) to authenticated;
