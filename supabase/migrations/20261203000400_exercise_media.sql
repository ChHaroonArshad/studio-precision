-- Reserved uploads remain unavailable to members until the server verifies the stored bytes.
create table studio_private.exercise_media (
  gym_id uuid not null,
  exercise_id uuid not null,
  id uuid not null default gen_random_uuid(),
  author uuid not null,
  request_id uuid not null,
  kind text not null check(kind in ('photo','thumbnail','clip')),
  mime text not null check(mime in ('image/png','video/mp4')),
  bytes integer not null check(bytes between 1 and 4194304),
  sha256 text not null check(sha256~'^[a-f0-9]{64}$'),
  width integer not null check(width between 1 and 2560),
  height integer not null check(height between 1 and 2560 and height*width<=4000000),
  seconds integer,
  description text not null check(length(btrim(description)) between 1 and 500),
  provenance text not null check(length(btrim(provenance)) between 1 and 300),
  state text not null default 'reserved' check(state in ('reserved','ready','archived')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default(clock_timestamp()+interval '30 minutes'),
  verified_at timestamptz,
  primary key(gym_id,id),
  unique(gym_id,author,request_id),
  foreign key(gym_id,exercise_id) references public.exercises(gym_id,id),
  foreign key(gym_id,author) references public.gym_members(gym_id,user_id),
  check((kind='clip' and mime='video/mp4' and seconds is not null and seconds between 1 and 30)
    or (kind<>'clip' and mime='image/png' and seconds is null and bytes<=2097152)),
  check((state='reserved')=(verified_at is null))
);
create unique index exercise_media_active_slot on studio_private.exercise_media(gym_id,exercise_id,kind) where state='ready';
create index exercise_media_author_queue on studio_private.exercise_media(gym_id,author,created_at desc);
create unique index exercise_media_active_hash on studio_private.exercise_media(gym_id,exercise_id,kind,sha256)
  where state in ('reserved','ready');

create table studio_private.workout_media_links (
  gym_id uuid not null,
  workout_id uuid not null,
  media_id uuid not null,
  primary key(gym_id,workout_id,media_id),
  foreign key(gym_id,workout_id) references public.workout_assignments(gym_id,id),
  foreign key(gym_id,media_id) references studio_private.exercise_media(gym_id,id)
);
create index workout_media_links_asset on studio_private.workout_media_links(gym_id,media_id,workout_id);
alter table studio_private.exercise_media enable row level security;
alter table studio_private.workout_media_links enable row level security;
revoke all on studio_private.exercise_media,studio_private.workout_media_links from public,anon,authenticated,service_role;

create role studio_exercise_media_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role studio_exercise_media_verifier nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_exercise_media_owner to current_user with inherit false,set true;
grant usage on schema studio_private,public to studio_exercise_media_owner;
grant usage on schema studio_private to studio_exercise_media_verifier;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_exercise_media_owner;
revoke studio_tenant_policy_reader from current_user;

grant select,insert on studio_private.exercise_media to studio_exercise_media_owner;
grant update(state,verified_at) on studio_private.exercise_media to studio_exercise_media_owner;
grant select,insert on studio_private.workout_media_links to studio_exercise_media_owner;
create policy exercise_media_owner on studio_private.exercise_media to studio_exercise_media_owner using(true) with check(true);
create policy workout_media_owner on studio_private.workout_media_links to studio_exercise_media_owner using(true) with check(true);
grant select(gym_id,id) on public.exercises to studio_exercise_media_owner;
grant select(id,status) on public.gyms to studio_exercise_media_owner;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_exercise_media_owner;
grant select(gym_id,id,status,user_id) on public.members to studio_exercise_media_owner;
grant select(gym_id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_exercise_media_owner;
grant select(gym_id,id,member_id) on public.workout_assignments to studio_exercise_media_owner;
grant select(gym_id,id,revision) on public.workout_templates to studio_exercise_media_owner;
grant select(gym_id,template_id,position,exercise_id) on public.workout_template_items to studio_exercise_media_owner;

create policy exercise_media_exercise on public.exercises for select to studio_exercise_media_owner using(true);
create policy exercise_media_verify_gym on public.gyms for select to studio_exercise_media_owner using(status='active');
create policy exercise_media_verify_author on public.gym_members for select to studio_exercise_media_owner
  using(status='active' and role in ('trainer','gym_admin'));
create policy exercise_media_scope_member on public.members for select to studio_exercise_media_owner
  using(status='active' and studio_private.has_active_gym_access(gym_id));
create policy exercise_media_scope_trainer on public.trainer_assignments for select to studio_exercise_media_owner
  using(ended_at is null and trainer_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'trainer'));
create policy exercise_media_assigned_workout on public.workout_assignments for select to studio_exercise_media_owner
  using(studio_private.has_active_gym_access(gym_id,'member'));
create policy exercise_media_capture_templates on public.workout_templates for select to studio_exercise_media_owner
  using(studio_private.has_active_gym_access(gym_id,'trainer'));
create policy exercise_media_capture_items on public.workout_template_items for select to studio_exercise_media_owner
  using(studio_private.has_active_gym_access(gym_id,'trainer'));

create function studio_private.exercise_media_path(p_gym uuid,p_exercise uuid,p_id uuid,p_mime text)
returns text language sql immutable set search_path='' as $$
  select p_gym::text||'/'||p_exercise::text||'/'||p_id::text||case when p_mime='video/mp4' then '.mp4' else '.png' end
$$;

create function studio_private.exercise_media_staff(p_gym uuid,p_role text) returns boolean
language sql stable set search_path='' as $$
  select p_role in ('gym_admin','trainer') and studio_private.has_active_gym_access(p_gym,p_role)
$$;

create function studio_private.exercise_media_reserve(
  p_gym uuid,p_role text,p_exercise uuid,p_request uuid,p jsonb
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); asset studio_private.exercise_media%rowtype;
  wanted_bytes integer; slots bigint;
begin
  if not coalesce(studio_private.exercise_media_staff(p_gym,p_role),false) then raise insufficient_privilege; end if;
  if p_request is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_gym::text,18001));
  if not coalesce(studio_private.exercise_media_staff(p_gym,p_role),false)
    or not exists(select from public.exercises e where (e.gym_id,e.id)=(p_gym,p_exercise)) then raise insufficient_privilege; end if;
  wanted_bytes:=(p->>'bytes')::integer;
  select * into asset from studio_private.exercise_media a where (a.gym_id,a.author,a.request_id)=(p_gym,caller,p_request);
  if found then
    if (asset.exercise_id,asset.kind,asset.mime,asset.bytes,asset.sha256,asset.width,asset.height,asset.seconds,asset.description,asset.provenance)
      is distinct from (p_exercise,p->>'kind',p->>'mime',wanted_bytes,p->>'sha256',(p->>'width')::integer,
        (p->>'height')::integer,(p->>'seconds')::integer,btrim(p->>'description'),btrim(p->>'provenance'))
      then raise serialization_failure; end if;
  else
    if p_role='trainer' and exists(select from studio_private.exercise_media a
      where (a.gym_id,a.exercise_id,a.kind,a.state)=(p_gym,p_exercise,p->>'kind','ready') and a.author<>caller)
      then raise insufficient_privilege; end if;
    -- Every slot reserves the full bucket object limit, including unverified direct uploads.
    select count(*) into slots from studio_private.exercise_media a where a.gym_id=p_gym;
    if slots>=64 then raise check_violation; end if;
    insert into studio_private.exercise_media(gym_id,exercise_id,author,request_id,kind,mime,bytes,sha256,width,height,seconds,description,provenance)
      values(p_gym,p_exercise,caller,p_request,p->>'kind',p->>'mime',wanted_bytes,p->>'sha256',(p->>'width')::integer,
        (p->>'height')::integer,(p->>'seconds')::integer,btrim(p->>'description'),btrim(p->>'provenance'))
    returning * into asset;
  end if;
  return jsonb_build_object('id',asset.id,'state',asset.state,'path',
    studio_private.exercise_media_path(asset.gym_id,asset.exercise_id,asset.id,asset.mime));
end $$;

create function studio_private.exercise_media_member_scope(p_gym uuid,p_asset uuid,p_workout uuid default null)
returns boolean language sql stable set search_path='' as $$
  select studio_private.has_active_gym_access(p_gym,'member') and exists(
    select from studio_private.workout_media_links l
    join public.workout_assignments w on (w.gym_id,w.id)=(l.gym_id,l.workout_id)
    join public.members m on (m.gym_id,m.id)=(w.gym_id,w.member_id)
    where (l.gym_id,l.media_id)=(p_gym,p_asset) and (p_workout is null or p_workout=w.id)
      and m.status='active' and m.user_id=studio_private.request_user_id())
$$;

create function studio_private.exercise_media_asset(p_gym uuid,p_role text,p_asset uuid,p_workout uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',a.id,'mime',a.mime,'description',a.description,
    'path',studio_private.exercise_media_path(a.gym_id,a.exercise_id,a.id,a.mime),'bytes',a.bytes,'hash',a.sha256)
  from studio_private.exercise_media a where (a.gym_id,a.id)=(p_gym,p_asset) and a.verified_at is not null
    and (studio_private.exercise_media_staff(p_gym,p_role)
      or (p_role='member' and p_workout is not null and studio_private.exercise_media_member_scope(p_gym,p_asset,p_workout)))
$$;

create function studio_private.exercise_media_listing(p_gym uuid,p_role text,p_exercise uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); result jsonb;
begin
  if not coalesce(studio_private.exercise_media_staff(p_gym,p_role),false) then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by created_at desc,id),'[]') into result from (
    select id,kind,description,provenance,state,created_at,p_role='gym_admin' or author=caller as editable
    from studio_private.exercise_media a where (a.gym_id,a.exercise_id)=(p_gym,p_exercise)
      and (a.verified_at is not null or a.author=caller or p_role='gym_admin')
    order by created_at desc,id limit 20
  ) r;
  return result;
end $$;

create function studio_private.exercise_media_set_archive(p_gym uuid,p_role text,p_asset uuid,p_archive boolean)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if p_archive is null or not coalesce(studio_private.exercise_media_staff(p_gym,p_role),false) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_gym::text,18001));
  if not coalesce(studio_private.exercise_media_staff(p_gym,p_role),false) then raise insufficient_privilege; end if;
  update studio_private.exercise_media set state=case when p_archive then 'archived' else 'ready' end
    where (gym_id,id)=(p_gym,p_asset) and verified_at is not null
      and (p_role='gym_admin' or author=studio_private.request_user_id());
  return found;
end $$;

create function studio_private.exercise_media_storage_guard(p_name text,p_write boolean)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); asset studio_private.exercise_media%rowtype;
  parts text[]; staff boolean;
begin
  if caller is null or p_name is null or length(p_name)>120
    or p_name !~ '^([a-f0-9-]{36}/){2}[a-f0-9-]{36}\.(png|mp4)$' then return false; end if;
  parts:=string_to_array(p_name,'/');
  select * into asset from studio_private.exercise_media a
    where (a.gym_id,a.exercise_id,a.id)=(parts[1]::uuid,parts[2]::uuid,left(parts[3],36)::uuid);
  if not found or studio_private.exercise_media_path(asset.gym_id,asset.exercise_id,asset.id,asset.mime)<>p_name
    then return false; end if;
  staff:=studio_private.has_active_gym_access(asset.gym_id,'gym_admin') or studio_private.has_active_gym_access(asset.gym_id,'trainer');
  if p_write then
    return staff and asset.author=caller and asset.state='reserved' and asset.expires_at>now();
  end if;
  return (staff and (asset.verified_at is not null or asset.author=caller and asset.expires_at>now()))
    or (asset.verified_at is not null and studio_private.exercise_media_member_scope(asset.gym_id,asset.id));
exception when invalid_text_representation then return false;
end $$;

create function studio_private.capture_workout_media() returns trigger language plpgsql security definer set search_path='' as $$
declare entry jsonb; template_position int; captured jsonb; snapshot jsonb:='[]'::jsonb;
begin
  for entry in select value from jsonb_array_elements(new.prescription) loop
    template_position:=(entry->>'position')::integer;
    select jsonb_agg(jsonb_build_object('id',a.id,'kind',a.kind,'description',a.description) order by a.kind)
      into captured from public.workout_templates t join public.workout_template_items i
        on (i.gym_id,i.template_id)=(t.gym_id,t.id)
      join studio_private.exercise_media a on (a.gym_id,a.exercise_id)=(i.gym_id,i.exercise_id)
      where (t.gym_id,t.id,t.revision,i.position)=(new.gym_id,new.template_id,new.template_revision,template_position) and a.state='ready';
    snapshot:=snapshot||jsonb_build_array(case when captured is null then entry-'media' else (entry-'media')||jsonb_build_object('media',captured) end);
  end loop;
  new.prescription:=snapshot;
  return new;
end $$;

create function studio_private.index_workout_media() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into studio_private.workout_media_links(gym_id,workout_id,media_id)
  select new.gym_id,new.id,(asset->>'id')::uuid from jsonb_array_elements(new.prescription) entry
  cross join lateral jsonb_array_elements(coalesce(entry->'media','[]')) asset on conflict do nothing;
  return new;
end
$$;

create trigger exercise_media_capture before insert on public.workout_assignments for each row execute function studio_private.capture_workout_media();
create trigger exercise_media_index after insert on public.workout_assignments for each row execute function studio_private.index_workout_media();

create function studio_private.exercise_media_verify(p_gym uuid,p_id uuid,p_actor uuid,p_hash text,p_size int)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare asset studio_private.exercise_media%rowtype; staff_role text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_gym::text,18001));
  select * into asset from studio_private.exercise_media a where (a.gym_id,a.id,a.author)=(p_gym,p_id,p_actor);
  if not found or (asset.sha256,asset.bytes) is distinct from (p_hash,p_size) then raise insufficient_privilege; end if;
  select role into staff_role from public.gym_members where (gym_id,user_id)=(p_gym,p_actor) and status='active'
    and role in ('gym_admin','trainer');
  if staff_role is null or not exists(select from public.gyms where (id,status)=(p_gym,'active')) then raise insufficient_privilege; end if;
  if asset.state='ready' then return true; end if;
  if asset.state<>'reserved' or asset.expires_at<=clock_timestamp() then return false; end if;
  if staff_role='trainer' and exists(select from studio_private.exercise_media a
    where (a.gym_id,a.exercise_id,a.kind,a.state)=(p_gym,asset.exercise_id,asset.kind,'ready') and a.author<>p_actor)
    then raise insufficient_privilege; end if;
  update studio_private.exercise_media set state='archived'
    where (gym_id,exercise_id,kind,state)=(p_gym,asset.exercise_id,asset.kind,'ready');
  update studio_private.exercise_media set state='ready',verified_at=clock_timestamp() where (gym_id,id)=(p_gym,p_id);
  return found;
end $$;

grant create on schema studio_private to studio_exercise_media_owner;
do $$
declare routine record;
begin
  for routine in select p.proname,p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='studio_private' and p.proname in (
      'exercise_media_path','exercise_media_staff','exercise_media_reserve','exercise_media_verify','exercise_media_member_scope',
      'exercise_media_asset','exercise_media_listing','exercise_media_set_archive','exercise_media_storage_guard','capture_workout_media','index_workout_media'
    )
  loop
    execute 'revoke all on function '||routine.signature||' from public,anon,authenticated,service_role';
    if routine.proname in ('exercise_media_reserve','exercise_media_asset','exercise_media_listing','exercise_media_set_archive','exercise_media_storage_guard') then
      execute 'grant execute on function '||routine.signature||' to authenticated';
    elsif routine.proname='exercise_media_verify' then
      execute 'grant execute on function '||routine.signature||' to studio_exercise_media_verifier';
    end if;
    execute 'alter function '||routine.signature||' owner to studio_exercise_media_owner';
  end loop;
end $$;
revoke create on schema studio_private from studio_exercise_media_owner;
revoke studio_exercise_media_owner from current_user;

create function public.exercise_media_reserve(p_gym uuid,p_role text,p_exercise uuid,p_request uuid,p jsonb)
returns jsonb language sql volatile set search_path='' as $$
  select studio_private.exercise_media_reserve($1,$2,$3,$4,$5)
$$;
create function public.exercise_media_asset(p_gym uuid,p_role text,p_asset uuid,p_workout uuid)
returns jsonb language sql stable set search_path='' as $$
  select studio_private.exercise_media_asset($1,$2,$3,$4)
$$;
create function public.exercise_media_listing(p_gym uuid,p_role text,p_exercise uuid)
returns jsonb language sql stable set search_path='' as $$
  select studio_private.exercise_media_listing($1,$2,$3)
$$;
create function public.exercise_media_set_archive(p_gym uuid,p_role text,p_asset uuid,p_archive boolean)
returns boolean language sql volatile set search_path='' as $$
  select studio_private.exercise_media_set_archive($1,$2,$3,$4)
$$;
revoke all on function public.exercise_media_reserve(uuid,text,uuid,uuid,jsonb),public.exercise_media_asset(uuid,text,uuid,uuid),
  public.exercise_media_listing(uuid,text,uuid),public.exercise_media_set_archive(uuid,text,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.exercise_media_reserve(uuid,text,uuid,uuid,jsonb),public.exercise_media_asset(uuid,text,uuid,uuid),
  public.exercise_media_listing(uuid,text,uuid),public.exercise_media_set_archive(uuid,text,uuid,boolean) to authenticated;

-- Disposable PostgreSQL can exercise the core without installing the Storage service.
-- A hosted project must support operation-aware RLS before enabling the private bucket.
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  if to_regprocedure('storage.allow_only_operation(text)') is null then raise exception 'Operation-aware Storage RLS is required'; end if;
  if exists(select from storage.buckets where id='studio-exercise-media' and public) then raise exception 'Exercise media bucket must be private'; end if;
  execute $policy$create policy studio_exercise_media_guard_select on storage.objects as restrictive for select to authenticated
    using (bucket_id<>'studio-exercise-media' or (storage.allow_only_operation('object.get_authenticated')
      and studio_private.exercise_media_storage_guard(name,false)))$policy$;
  execute $policy$create policy studio_exercise_media_guard_insert on storage.objects as restrictive for insert to authenticated
    with check (bucket_id<>'studio-exercise-media' or (storage.allow_only_operation('object.upload')
      and studio_private.exercise_media_storage_guard(name,true)))$policy$;
  execute $policy$create policy studio_exercise_media_download on storage.objects for select to authenticated
    using (bucket_id='studio-exercise-media' and storage.allow_only_operation('object.get_authenticated')
      and studio_private.exercise_media_storage_guard(name,false))$policy$;
  execute $policy$create policy studio_exercise_media_upload on storage.objects for insert to authenticated
    with check (bucket_id='studio-exercise-media' and storage.allow_only_operation('object.upload')
      and studio_private.exercise_media_storage_guard(name,true))$policy$;
  execute $policy$create policy studio_exercise_media_no_rewrite on storage.objects as restrictive for update to authenticated
    using (bucket_id<>'studio-exercise-media') with check (bucket_id<>'studio-exercise-media')$policy$;
  execute $policy$create policy studio_exercise_media_no_delete on storage.objects as restrictive for delete to authenticated
    using (bucket_id<>'studio-exercise-media')$policy$;
  execute $policy$create policy studio_exercise_media_no_anonymous on storage.objects as restrictive for all to anon
    using (bucket_id<>'studio-exercise-media') with check (bucket_id<>'studio-exercise-media')$policy$;
end $$;
