create unique index trainer_assignments_coaching_scope on public.trainer_assignments(gym_id,member_id,id);

create table studio_private.coaching_revisions (
  gym_id uuid not null,
  member_id uuid not null,
  owner_id uuid not null,
  record_id uuid not null,
  revision integer not null check(revision > 0),
  request_id uuid not null,
  author_id uuid not null,
  kind text not null check(kind in ('coaching','outcome','workout_note','measurement','consent')),
  workout_id uuid,
  assignment_id uuid,
  content jsonb not null check(jsonb_typeof(content)='object'),
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,member_id,record_id,revision),
  unique(gym_id,member_id,author_id,request_id),
  foreign key(gym_id,member_id) references public.members(gym_id,id),
  foreign key(gym_id,member_id,workout_id) references public.workout_assignments(gym_id,member_id,id),
  foreign key(gym_id,member_id,assignment_id) references public.trainer_assignments(gym_id,member_id,id),
  check((kind in ('outcome','workout_note'))=(workout_id is not null)),
  check(assignment_id is not null or kind='workout_note')
);
create index coaching_member_history on studio_private.coaching_revisions(gym_id,member_id,owner_id,recorded_at desc);
alter table studio_private.coaching_revisions enable row level security;
revoke all on studio_private.coaching_revisions from public,anon,authenticated,service_role;

create role studio_coaching_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_coaching_operator to current_user with inherit false, set true;
grant usage on schema public,studio_private to studio_coaching_operator;
grant execute on function studio_private.request_user_id() to studio_coaching_operator;
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid,text) to studio_coaching_operator;
revoke studio_tenant_policy_reader from current_user;
grant studio_progress_operator to current_user with inherit true, set false;
revoke execute on function studio_private.progress_measurements(jsonb),studio_private.progress_decimal(text,numeric,numeric) from public,anon,authenticated,service_role;
grant execute on function studio_private.progress_measurements(jsonb),studio_private.progress_decimal(text,numeric,numeric) to studio_coaching_operator;
revoke studio_progress_operator from current_user;

grant select(gym_id,id,user_id,status) on public.members to studio_coaching_operator;
grant select(gym_id,member_id,trainer_id,id,ended_at) on public.trainer_assignments to studio_coaching_operator;
grant select(gym_id,member_id,id) on public.workout_assignments to studio_coaching_operator;
grant select(gym_id,user_id,status,role) on public.gym_members to studio_coaching_operator;
grant select,insert on studio_private.coaching_revisions to studio_coaching_operator;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_coaching_operator;

create policy coaching_operate_roster on public.gym_members for select to studio_coaching_operator
  using(role='trainer' and status='active' and studio_private.has_active_gym_access(gym_id,'member'));
create policy coaching_operate_assignments on public.trainer_assignments for select to studio_coaching_operator
  using(ended_at is null and (
    (trainer_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'trainer'))
    or (studio_private.has_active_gym_access(gym_id,'member') and exists (
      select 1 from public.gym_members gm where gm.gym_id=trainer_assignments.gym_id and gm.user_id=trainer_assignments.trainer_id
    ))
  ));
create policy coaching_operate_members on public.members for select to studio_coaching_operator
  using(status='active' and (
    (user_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'member'))
    or exists(select 1 from public.trainer_assignments a where a.gym_id=members.gym_id and a.member_id=members.id
      and a.trainer_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'trainer'))
  ));
create policy coaching_operate_workouts on public.workout_assignments for select to studio_coaching_operator
  using(exists(select 1 from public.members m where m.gym_id=workout_assignments.gym_id and m.id=workout_assignments.member_id));
create policy coaching_operate_fence on studio_private.trainer_assignment_fences for all to studio_coaching_operator
  using(studio_private.has_active_gym_access(gym_id,'trainer') or studio_private.has_active_gym_access(gym_id,'member'))
  with check(studio_private.has_active_gym_access(gym_id,'trainer') or studio_private.has_active_gym_access(gym_id,'member'));
create policy coaching_read_revisions on studio_private.coaching_revisions for select to studio_coaching_operator
  using(exists(select 1 from public.members m where m.gym_id=coaching_revisions.gym_id and m.id=coaching_revisions.member_id
    and m.user_id=coaching_revisions.owner_id));
create policy coaching_append_revisions on studio_private.coaching_revisions for insert to studio_coaching_operator
  with check(author_id=studio_private.request_user_id() and exists(
    select 1 from public.members m where m.gym_id=coaching_revisions.gym_id and m.id=coaching_revisions.member_id
      and m.user_id=coaching_revisions.owner_id
  ));

create function studio_private.coaching_scope(p_gym uuid,p_role text,p_member uuid,p_workout uuid)
returns table(member_id uuid,owner_id uuid,assignment_id uuid)
language plpgsql stable security invoker set search_path='' as $$
begin
  if p_role is null or p_role not in ('member','trainer')
    or not studio_private.has_active_gym_access(p_gym,p_role) then raise insufficient_privilege; end if;
  return query select m.id,m.user_id,a.id from public.members m
    left join public.trainer_assignments a on a.gym_id=m.gym_id and a.member_id=m.id
    where m.gym_id=p_gym and m.user_id is not null
      and ((p_role='member' and m.user_id=studio_private.request_user_id() and (p_member is null or m.id=p_member))
        or (p_role='trainer' and m.id=p_member and a.trainer_id=studio_private.request_user_id()))
      and (p_workout is null or exists(select 1 from public.workout_assignments w
        where w.gym_id=p_gym and w.member_id=m.id and w.id=p_workout));
end $$;

create function studio_private.coaching_records(p_gym uuid,p_role text,p_member uuid,p_workout uuid,p_before timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope record; allowed boolean;
begin
  select * into scope from studio_private.coaching_scope(p_gym,p_role,p_member,p_workout);
  if not found then return '{"kind":"unavailable"}'; end if;
  select coalesce((select (r.content->>'allowed')::boolean from studio_private.coaching_revisions r
    where r.gym_id=p_gym and r.member_id=scope.member_id and r.owner_id=scope.owner_id
      and r.assignment_id=scope.assignment_id and r.kind='consent'
    order by r.recorded_at desc,r.revision desc limit 1),false) into allowed;
  return jsonb_build_object('kind','ready','assigned',scope.assignment_id is not null,'measurement_allowed',allowed,'rows',(
    select coalesce(jsonb_agg(to_jsonb(row) order by row.recorded_at desc,row.record_id desc),'[]') from (
      select r.record_id,r.revision,r.kind,r.content,r.recorded_at,
        (r.author_id=studio_private.request_user_id()) as mine,
        coalesce(r.assignment_id=scope.assignment_id,false) as shared
      from (
        select distinct on (c.record_id) c.* from studio_private.coaching_revisions c
        where c.gym_id=p_gym and c.member_id=scope.member_id and c.owner_id=scope.owner_id
          and c.workout_id is not distinct from p_workout and c.kind<>'consent'
        order by c.record_id,c.revision desc
      ) r where (p_before is null or r.recorded_at<p_before)
        and (p_role='member' or (r.assignment_id=scope.assignment_id and (r.kind<>'measurement' or allowed)))
      order by r.recorded_at desc,r.record_id desc limit 21
    ) row
  ));
end $$;

create function studio_private.coaching_save(p_gym uuid,p_role text,p_member uuid,p_workout uuid,p_kind text,
  p_request uuid,p_record uuid,p_revision integer,p_content jsonb)
returns text language plpgsql volatile security definer set search_path='' as $$
declare scope record; existing studio_private.coaching_revisions%rowtype; actor uuid; association uuid; value jsonb;
begin
  if p_role is null or p_role not in ('member','trainer') or not studio_private.has_active_gym_access(p_gym,p_role)
    then raise insufficient_privilege; end if;
  insert into studio_private.trainer_assignment_fences values(p_gym) on conflict(gym_id) do update set gym_id=excluded.gym_id;
  select * into scope from studio_private.coaching_scope(p_gym,p_role,p_member,p_workout);
  if not found then raise insufficient_privilege; end if;
  actor:=studio_private.request_user_id();
  if p_request is null or p_revision is null or p_revision<0 or p_content is null or jsonb_typeof(p_content)<>'object'
    or octet_length(p_content::text)>8000 or p_kind is null
    or (p_kind in ('outcome','workout_note'))<>(p_workout is not null) then raise invalid_parameter_value; end if;
  association:=scope.assignment_id;
  case p_kind
    when 'consent' then
      if p_role<>'member' or association is null or p_record is not null or p_revision<>0
        or jsonb_typeof(p_content->'allowed') is distinct from 'boolean' then raise insufficient_privilege; end if;
      value:=jsonb_build_object('allowed',(p_content->>'allowed')::boolean);
    when 'measurement' then
      if p_role<>'trainer' or not coalesce((select (r.content->>'allowed')::boolean from studio_private.coaching_revisions r
        where r.gym_id=p_gym and r.member_id=scope.member_id and r.owner_id=scope.owner_id
          and r.assignment_id=association and r.kind='consent' order by r.recorded_at desc,r.revision desc limit 1),false)
        then raise insufficient_privilege; end if;
      value:=studio_private.progress_measurements(p_content-'notes');
    when 'coaching','outcome','workout_note' then
      if (p_kind='workout_note')<>(p_role='member') then raise insufficient_privilege; end if;
      if p_kind='workout_note' and coalesce(p_content->>'share','false')<>'true' then association:=null; end if;
      if p_kind='workout_note' and p_content->>'share'='true' and association is null then raise insufficient_privilege; end if;
      if jsonb_typeof(p_content->'text') is distinct from 'string'
        or length(btrim(p_content->>'text')) not between 1 and 1500 then raise invalid_parameter_value; end if;
      value:=jsonb_build_object('text',btrim(p_content->>'text'));
    else raise invalid_parameter_value;
  end case;
  select * into existing from studio_private.coaching_revisions r where r.gym_id=p_gym and r.member_id=scope.member_id
    and r.owner_id=scope.owner_id and r.author_id=actor and r.request_id=p_request;
  if found then
    if existing.kind=p_kind and existing.workout_id is not distinct from p_workout
      and existing.assignment_id is not distinct from association and existing.content=value
      and existing.revision=p_revision+1 and (p_record is null or existing.record_id=p_record) then return 'saved'; end if;
    return 'conflict';
  end if;
  if p_record is not null then
    select * into existing from studio_private.coaching_revisions r where r.gym_id=p_gym and r.member_id=scope.member_id
      and r.owner_id=scope.owner_id and r.record_id=p_record order by r.revision desc limit 1;
    if not found or existing.author_id<>actor or existing.kind<>p_kind or existing.workout_id is distinct from p_workout
      or (p_kind<>'workout_note' and existing.assignment_id is distinct from association) then raise insufficient_privilege; end if;
    if existing.revision<>p_revision then return 'conflict'; end if;
  elsif p_revision<>0 then return 'conflict'; end if;
  insert into studio_private.coaching_revisions(gym_id,member_id,owner_id,record_id,revision,request_id,author_id,kind,workout_id,assignment_id,content)
    values(p_gym,scope.member_id,scope.owner_id,coalesce(p_record,gen_random_uuid()),p_revision+1,p_request,actor,p_kind,p_workout,association,value);
  return 'saved';
end $$;

create function public.coaching_records(p_gym uuid,p_role text,p_member uuid,p_workout uuid,p_before timestamptz default null)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.coaching_records($1,$2,$3,$4,$5) $$;
create function public.coaching_save(p_gym uuid,p_role text,p_member uuid,p_workout uuid,p_kind text,
  p_request uuid,p_record uuid,p_revision integer,p_content jsonb)
returns text language sql volatile security invoker set search_path='' as $$ select studio_private.coaching_save($1,$2,$3,$4,$5,$6,$7,$8,$9) $$;

revoke all on function studio_private.coaching_scope(uuid,text,uuid,uuid),
  studio_private.coaching_records(uuid,text,uuid,uuid,timestamptz),public.coaching_records(uuid,text,uuid,uuid,timestamptz),
  studio_private.coaching_save(uuid,text,uuid,uuid,text,uuid,uuid,integer,jsonb),public.coaching_save(uuid,text,uuid,uuid,text,uuid,uuid,integer,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function studio_private.coaching_records(uuid,text,uuid,uuid,timestamptz),public.coaching_records(uuid,text,uuid,uuid,timestamptz),
  studio_private.coaching_save(uuid,text,uuid,uuid,text,uuid,uuid,integer,jsonb),public.coaching_save(uuid,text,uuid,uuid,text,uuid,uuid,integer,jsonb)
  to authenticated;
grant create on schema studio_private to studio_coaching_operator;
alter function studio_private.coaching_scope(uuid,text,uuid,uuid) owner to studio_coaching_operator;
alter function studio_private.coaching_records(uuid,text,uuid,uuid,timestamptz) owner to studio_coaching_operator;
alter function studio_private.coaching_save(uuid,text,uuid,uuid,text,uuid,uuid,integer,jsonb) owner to studio_coaching_operator;
revoke create on schema studio_private from studio_coaching_operator;
revoke studio_coaching_operator from current_user;
