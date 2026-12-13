create role studio_identity_image_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_identity_image_owner to current_user with inherit false,set true;

create table studio_private.identity_images (
  id uuid primary key default gen_random_uuid(),
  subject uuid not null,
  kind text not null check(kind in ('logo','profile')),
  gym_id uuid references public.gyms(id) on delete restrict,
  author uuid not null,
  request_id uuid not null,
  expected uuid,
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  bytes integer not null check(bytes between 1 and 1048576),
  state text not null default 'reserved' check(state in ('reserved','ready','replaced')),
  reserved_at timestamptz not null default clock_timestamp(),
  verified_at timestamptz,
  unique(kind,subject,author,request_id),
  check((kind='logo' and gym_id is not null and subject=gym_id) or (kind='profile' and gym_id is null and subject=author)),
  check((state='reserved')=(verified_at is null))
);
create unique index identity_images_current on studio_private.identity_images(kind,subject) where state='ready';
create index identity_images_gym on studio_private.identity_images(gym_id) where gym_id is not null;
alter table studio_private.identity_images enable row level security;
revoke all on studio_private.identity_images from public,anon,authenticated,service_role;
grant usage on schema public,studio_private to studio_identity_image_owner;
grant execute on function studio_private.comm_identity(uuid,text) to studio_identity_image_owner;
grant select(id,status) on public.gyms to studio_identity_image_owner;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_identity_image_owner;
create policy identity_image_active_gym on public.gyms for select to studio_identity_image_owner using(status='active');
create policy identity_image_active_admin on public.gym_members for select to studio_identity_image_owner using(status='active' and role='gym_admin');
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_identity_image_owner;
create policy identity_image_fence on studio_private.trainer_assignment_fences for all to studio_identity_image_owner using(true) with check(true);
grant select, insert(kind,subject,gym_id,author,request_id,expected,sha256,bytes), update(state,verified_at)
  on studio_private.identity_images to studio_identity_image_owner;
create policy identity_image_worker on studio_private.identity_images to studio_identity_image_owner using(true) with check(true);
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_identity_image_owner;
revoke studio_tenant_policy_reader from current_user;
grant create on schema studio_private to studio_identity_image_owner;
set role studio_identity_image_owner;

create function studio_private.identity_image_path(p_kind text,p_subject uuid,p_id uuid) returns text
language sql immutable set search_path='' as $$ select p_kind||'/'||p_subject||'/'||p_id||'.png' $$;

create function studio_private.identity_image_reserve(p_kind text,p_gym uuid,p_request uuid,p_expected uuid,p_hash text,p_bytes integer)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); target uuid; asset studio_private.identity_images%rowtype; current_id uuid;
begin
  if actor is null or not studio_private.comm_identity(actor,'in_app') or p_kind is null or p_kind not in ('profile','logo')
    or (p_kind='profile' and p_gym is not null)
    or (p_kind='logo' and not coalesce(studio_private.has_active_gym_access(p_gym,'gym_admin'),false)) then raise insufficient_privilege; end if;
  if p_request is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_bytes is null or p_bytes not between 1 and 1048576
    then raise invalid_parameter_value; end if;
  target:=coalesce(p_gym,actor);
  perform pg_advisory_xact_lock(hashtextextended(p_kind||':'||target,22119));
  if p_kind='logo' and not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select * into asset from studio_private.identity_images where (kind,subject,author,request_id)=(p_kind,target,actor,p_request);
  if found then
    if (asset.expected,asset.sha256,asset.bytes) is distinct from (p_expected,p_hash,p_bytes) then raise unique_violation; end if;
  else
    select id into current_id from studio_private.identity_images where (kind,subject,state)=(p_kind,target,'ready');
    if current_id is distinct from p_expected then return jsonb_build_object('state','stale'); end if;
    -- Bound unverified uploads and retained versions before a managed retention policy is enabled.
    if (select count(*) from studio_private.identity_images where (kind,subject)=(p_kind,target))>=40
      or (select count(*) from studio_private.identity_images where (kind,subject,state)=(p_kind,target,'reserved')
        and reserved_at>clock_timestamp()-interval '30 minutes')>=4 then return jsonb_build_object('state','limit'); end if;
    insert into studio_private.identity_images(kind,subject,gym_id,author,request_id,expected,sha256,bytes)
      values(p_kind,target,p_gym,actor,p_request,p_expected,p_hash,p_bytes) returning * into asset;
  end if;
  if asset.state='replaced' or (asset.state='reserved' and asset.reserved_at<=clock_timestamp()-interval '30 minutes')
    then return jsonb_build_object('state','stale'); end if;
  return jsonb_build_object('state',asset.state,'id',asset.id,'path',studio_private.identity_image_path(p_kind,target,asset.id));
end $$;

create function studio_private.identity_image_current(p_kind text,p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); result jsonb;
begin
  if actor is null or not studio_private.comm_identity(actor,'in_app') or p_kind is null or p_kind not in ('profile','logo')
    or (p_kind='profile' and p_gym is not null)
    or (p_kind='logo' and not coalesce(studio_private.has_active_gym_access(p_gym,null),false)) then raise insufficient_privilege; end if;
  select jsonb_build_object('id',id,'path',studio_private.identity_image_path(kind,subject,id),'hash',sha256,'bytes',bytes)
    into result from studio_private.identity_images where (kind,subject,state)=(p_kind,coalesce(p_gym,actor),'ready');
  return result;
end $$;

create function studio_private.identity_image_storage_guard(p_path text,p_upload boolean) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); asset studio_private.identity_images%rowtype; parts text[];
begin
  if actor is null or not studio_private.comm_identity(actor,'in_app') or p_path is null or p_path !~ '^(logo|profile)/[a-f0-9-]{36}/[a-f0-9-]{36}[.]png$' or p_upload is null then return false; end if;
  parts:=string_to_array(p_path,'/');
  select * into asset from studio_private.identity_images where id=left(parts[3],36)::uuid;
  if not found or studio_private.identity_image_path(asset.kind,asset.subject,asset.id)<>p_path then return false; end if;
  if not p_upload and asset.state='ready' then
    return case when asset.kind='profile' then actor=asset.subject else studio_private.has_active_gym_access(asset.gym_id,null) end;
  end if;
  return asset.state='reserved' and actor=asset.author and asset.reserved_at>now()-interval '30 minutes'
    and (asset.kind='profile' or studio_private.has_active_gym_access(asset.gym_id,'gym_admin'));
exception when invalid_text_representation then return false;
end $$;

create function studio_private.identity_image_verify(p_id uuid,p_actor uuid,p_hash text,p_bytes integer) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare asset studio_private.identity_images%rowtype; current_id uuid;
begin
  select * into asset from studio_private.identity_images where (id,author)=(p_id,p_actor);
  if not found or (asset.sha256,asset.bytes) is distinct from (p_hash,p_bytes) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(asset.kind||':'||asset.subject,22119));
  if asset.kind='logo' then
    insert into studio_private.trainer_assignment_fences(gym_id) values(asset.gym_id) on conflict(gym_id) do update set gym_id=excluded.gym_id;
    if not exists(select from public.gyms where (id,status)=(asset.gym_id,'active')) or not exists(
      select from public.gym_members where (gym_id,user_id,status,role)=(asset.gym_id,p_actor,'active','gym_admin')) then return false; end if;
  end if;
  if not studio_private.comm_identity(p_actor,'in_app') then return false; end if;
  select id into current_id from studio_private.identity_images where (kind,subject,state)=(asset.kind,asset.subject,'ready');
  if current_id=p_id then return true; end if;
  if current_id is distinct from asset.expected or asset.state<>'reserved' or asset.reserved_at<=clock_timestamp()-interval '30 minutes' then return false; end if;
  update studio_private.identity_images set state='replaced' where id=current_id;
  update studio_private.identity_images set state='ready',verified_at=clock_timestamp() where id=p_id;
  return found;
end $$;

revoke all on function studio_private.identity_image_reserve(text,uuid,uuid,uuid,text,integer),
  studio_private.identity_image_current(text,uuid),studio_private.identity_image_storage_guard(text,boolean),
  studio_private.identity_image_verify(uuid,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.identity_image_reserve(text,uuid,uuid,uuid,text,integer),
  studio_private.identity_image_current(text,uuid),studio_private.identity_image_storage_guard(text,boolean) to authenticated;
grant execute on function studio_private.identity_image_verify(uuid,uuid,text,integer) to studio_exercise_media_verifier;
reset role;
revoke create on schema studio_private from studio_identity_image_owner;
revoke studio_identity_image_owner from current_user;

create function public.identity_image_reserve(p_kind text,p_gym uuid,p_request uuid,p_expected uuid,p_hash text,p_bytes integer)
returns jsonb language sql volatile security invoker set search_path='' as $$ select studio_private.identity_image_reserve($1,$2,$3,$4,$5,$6) $$;
create function public.identity_image_current(p_kind text,p_gym uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select studio_private.identity_image_current($1,$2) $$;
revoke all on function public.identity_image_reserve(text,uuid,uuid,uuid,text,integer),public.identity_image_current(text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.identity_image_reserve(text,uuid,uuid,uuid,text,integer),public.identity_image_current(text,uuid) to authenticated;

-- Provision this private 1 MiB PNG bucket only through separately approved native Storage configuration.
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  if to_regprocedure('storage.allow_only_operation(text)') is null then raise exception 'Operation-aware Storage RLS is required'; end if;
  if exists(select from storage.buckets where id='studio-identity-images' and public) then raise exception 'Identity images bucket must be private'; end if;
  execute $p$create policy studio_identity_images_read_guard on storage.objects as restrictive for select to authenticated
    using(bucket_id<>'studio-identity-images' or (storage.allow_only_operation('object.get_authenticated') and studio_private.identity_image_storage_guard(name,false)))$p$;
  execute $p$create policy studio_identity_images_read on storage.objects for select to authenticated
    using(bucket_id='studio-identity-images' and storage.allow_only_operation('object.get_authenticated') and studio_private.identity_image_storage_guard(name,false))$p$;
  execute $p$create policy studio_identity_images_upload_guard on storage.objects as restrictive for insert to authenticated
    with check(bucket_id<>'studio-identity-images' or (storage.allow_only_operation('object.upload') and studio_private.identity_image_storage_guard(name,true)))$p$;
  execute $p$create policy studio_identity_images_upload on storage.objects for insert to authenticated
    with check(bucket_id='studio-identity-images' and storage.allow_only_operation('object.upload') and studio_private.identity_image_storage_guard(name,true))$p$;
  execute $p$create policy studio_identity_images_no_rewrite on storage.objects as restrictive for update to authenticated
    using(bucket_id<>'studio-identity-images') with check(bucket_id<>'studio-identity-images')$p$;
  execute $p$create policy studio_identity_images_no_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'studio-identity-images')$p$;
  execute $p$create policy studio_identity_images_no_anonymous on storage.objects as restrictive for all to anon
    using(bucket_id<>'studio-identity-images') with check(bucket_id<>'studio-identity-images')$p$;
end $$;
