alter table studio_private.platform_operators drop constraint platform_operators_permissions_check,
  add constraint platform_operators_permissions_check check (
    cardinality(permissions) between 1 and 9 and array_position(permissions,null) is null
    and permissions <@ array['overview','provision','gym_status','audit','identity_directory','account_access',
      'identity_suspend','owner_identity','support_notes']::text[] and permissions @> array['overview']::text[]
  );
alter table studio_private.platform_audit drop constraint platform_audit_action_check,
  add constraint platform_audit_action_check check (action in (
    'gym_provisioned','invitation_issued','invitation_cancelled','invitation_accepted',
    'gym_suspended','gym_restored','operator_bootstrapped','operator_revoked','operator_recovered',
    'operation_denied','identity_directory_viewed','account_suspended','account_restored',
    'application_access_suspended','application_access_restored','owner_identity_viewed','support_notes_viewed','support_note_added'
  ));

create table studio_private.platform_identity_events (
  user_id uuid not null references auth.users(id) on delete restrict,
  revision integer not null check(revision>0),
  suspended boolean not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  reason text not null check ((suspended and reason in ('policy_review','client_request')) or (not suspended and reason='access_restored')),
  occurred_at timestamptz not null default clock_timestamp(),
  primary key(user_id,revision),
  check(actor_id<>user_id)
);
create table studio_private.platform_support_notes (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 1200),
  created_at timestamptz not null default clock_timestamp(),
  unique(gym_id,actor_id,request_id)
);
create index platform_support_note_list on studio_private.platform_support_notes(gym_id,created_at desc,id);
alter table studio_private.platform_identity_events enable row level security;
alter table studio_private.platform_support_notes enable row level security;
revoke all on studio_private.platform_identity_events,studio_private.platform_support_notes from public,anon,authenticated,service_role;

create function studio_private.application_identity_active(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select p_user is not null and not coalesce((select e.suspended from studio_private.platform_identity_events e
    where e.user_id=p_user order by e.revision desc limit 1),false)
$$;
revoke all on function studio_private.application_identity_active(uuid) from public,anon,authenticated,service_role;

-- Check the live application hold on every new tenant operation and protected object read.
create or replace function studio_private.request_user_id() returns uuid
language sql stable security definer set search_path='' as $$
  select case when claim.jwt->>'is_anonymous' is distinct from 'true'
    and (claim.jwt->'amr' is null or jsonb_typeof(claim.jwt->'amr')='array')
    and not coalesce(claim.jwt->'amr' @> '[{"method":"recovery"}]'::jsonb,false)
    and not coalesce(claim.jwt->'amr' @> '["recovery"]'::jsonb,false)
    and studio_private.application_identity_active(auth.uid()) then auth.uid() end
  from (select nullif(current_setting('request.jwt.claims',true),'')::jsonb as jwt) claim
$$;

create or replace function studio_private.platform_identity() returns table(id uuid,email text)
language sql stable security definer set search_path='' as $$
  select u.id,lower(btrim(u.email)) from auth.users u
  cross join (select nullif(current_setting('request.jwt.claims',true),'')::jsonb as jwt) c
  where u.id=(select studio_private.request_user_id()) and u.id::text=c.jwt->>'sub' and c.jwt->>'role'='authenticated'
    and not u.is_anonymous and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
$$;

create or replace function studio_private.comm_identity(p_user uuid,p_channel text) returns boolean
language sql stable security definer set search_path='' as $$
 select studio_private.application_identity_active(p_user) and exists(select from auth.users u where u.id=p_user
   and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
   and case p_channel when 'in_app' then true when 'email' then u.email_confirmed_at is not null and u.email is not null and length(btrim(u.email))>0
     when 'sms' then u.phone_confirmed_at is not null and u.phone ~ '^\+?[1-9][0-9]{7,14}$'
     when 'whatsapp' then u.phone_confirmed_at is not null and u.phone ~ '^\+?[1-9][0-9]{7,14}$' else false end)
$$;

create function public.application_account_available() returns boolean
language sql stable security invoker set search_path='' as $$ select studio_private.request_user_id() is not null $$;
revoke all on function public.application_account_available() from public,anon,authenticated,service_role;
grant execute on function public.application_account_available() to authenticated;

create function studio_private.platform_identity_control(p_user uuid,p_expected integer,p_suspend boolean,p_reason text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid; previous record;
  claims jsonb:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
begin
  perform studio_private.platform_lock();
  actor:=studio_private.platform_actor('identity_suspend');
  if actor is null or studio_private.platform_actor('identity_directory') is null then raise insufficient_privilege; end if;
  if not exists(select from jsonb_array_elements(case when jsonb_typeof(claims->'amr')='array' then claims->'amr' else '[]'::jsonb end) m(entry)
    where m.entry->>'method'='totp' and case when jsonb_typeof(m.entry->'timestamp')='number'
      then (m.entry->>'timestamp')::numeric between extract(epoch from statement_timestamp())-600
        and extract(epoch from statement_timestamp())+30 else false end) then return 'step_up'; end if;
  if p_user is null or p_expected is null or p_expected<0 or p_suspend is null or p_reason is null
    or (p_suspend and p_reason not in ('policy_review','client_request'))
    or (not p_suspend and p_reason<>'access_restored') then return 'invalid'; end if;
  -- Operator recovery stays under the existing audited operator-maintenance path, including the last operator.
  if actor=p_user or exists(select from studio_private.platform_operators where user_id=p_user) then return 'protected'; end if;
  if not exists(select from auth.users where id=p_user and not is_anonymous and deleted_at is null) then return 'missing'; end if;
  select suspended,revision into previous from studio_private.platform_identity_events where user_id=p_user order by revision desc limit 1;
  if coalesce(previous.revision,0)<>p_expected or coalesce(previous.suspended,false)=p_suspend then return 'stale'; end if;
  if p_suspend and exists(select from public.gym_members m join public.gyms g on g.id=m.gym_id
    where m.user_id=p_user and m.status='active' and m.role='gym_admin' and g.status='active'
      and not exists(select from public.gym_members other join auth.users u on u.id=other.user_id
        where other.gym_id=m.gym_id and other.user_id<>p_user and other.status='active' and other.role='gym_admin'
          and not u.is_anonymous and u.deleted_at is null and u.email_confirmed_at is not null
          and (u.banned_until is null or u.banned_until<=statement_timestamp())
          and studio_private.application_identity_active(other.user_id))) then return 'last_admin'; end if;
  insert into studio_private.platform_identity_events(user_id,revision,suspended,actor_id,reason)
    values(p_user,p_expected+1,p_suspend,actor,p_reason);
  insert into studio_private.platform_audit(actor_id,target_id,action,reason_code)
    values(actor,p_user,case when p_suspend then 'application_access_suspended' else 'application_access_restored' end,p_reason);
  return 'updated';
end $$;

create function studio_private.platform_registered_count() returns bigint
language plpgsql stable security definer set search_path='' as $$
begin
  if studio_private.platform_actor('overview') is null then raise insufficient_privilege; end if;
  return (select count(*) from auth.users where not is_anonymous and deleted_at is null);
end $$;

create function studio_private.platform_gym_support(p_gym uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare owner_actor uuid:=studio_private.platform_actor('owner_identity'); notes_actor uuid:=studio_private.platform_actor('support_notes');
begin
  if owner_actor is null and notes_actor is null then raise insufficient_privilege; end if;
  if not exists(select from public.gyms where id=p_gym) then return null; end if;
  if owner_actor is not null then insert into studio_private.platform_audit(actor_id,gym_id,action) values(owner_actor,p_gym,'owner_identity_viewed'); end if;
  if notes_actor is not null then insert into studio_private.platform_audit(actor_id,gym_id,action) values(notes_actor,p_gym,'support_notes_viewed'); end if;
  return jsonb_build_object('owner',case when owner_actor is not null then (
      select jsonb_build_object('full_name',p.full_name,'email',u.email) from studio_private.owner_provisions o
      join auth.users u on u.id=o.actor_id left join public.profiles p on p.id=u.id
      where o.gym_id=p_gym and u.deleted_at is null and u.email_confirmed_at is not null and not u.is_anonymous) end,
    'notes',case when notes_actor is not null then (select coalesce(jsonb_agg(to_jsonb(n) order by n.created_at desc,n.id),'[]') from (
      select id,actor_id,body,created_at from studio_private.platform_support_notes where gym_id=p_gym order by created_at desc,id limit 20) n) end);
end $$;

create function studio_private.platform_add_support_note(p_gym uuid,p_request uuid,p_body text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.platform_actor('support_notes'); note uuid; normalized_body text:=btrim(p_body);
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_request is null or p_body is null or length(normalized_body) not between 1 and 1200 then raise invalid_parameter_value; end if;
  insert into studio_private.platform_support_notes(gym_id,actor_id,request_id,body) values(p_gym,actor,p_request,normalized_body)
    on conflict(gym_id,actor_id,request_id) do nothing returning id into note;
  if note is null then return exists(select from studio_private.platform_support_notes n
    where (n.gym_id,n.actor_id,n.request_id,n.body)=(p_gym,actor,p_request,normalized_body)); end if;
  insert into studio_private.platform_audit(actor_id,gym_id,target_id,action) values(actor,p_gym,note,'support_note_added');
  return true;
end $$;

create function public.platform_identity_control(p_user uuid,p_expected integer,p_suspend boolean,p_reason text) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.platform_identity_control($1,$2,$3,$4) $$;
create function public.platform_registered_count() returns bigint language sql stable security invoker set search_path='' as $$ select studio_private.platform_registered_count() $$;
create function public.platform_gym_support(p_gym uuid) returns jsonb language sql volatile security invoker set search_path='' as $$ select studio_private.platform_gym_support($1) $$;
create function public.platform_add_support_note(p_gym uuid,p_request uuid,p_body text) returns boolean
language sql volatile security invoker set search_path='' as $$ select studio_private.platform_add_support_note($1,$2,$3) $$;
revoke all on function studio_private.platform_identity_control(uuid,integer,boolean,text),studio_private.platform_registered_count(),
  studio_private.platform_gym_support(uuid),studio_private.platform_add_support_note(uuid,uuid,text),
  public.platform_identity_control(uuid,integer,boolean,text),public.platform_registered_count(),
  public.platform_gym_support(uuid),public.platform_add_support_note(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.platform_identity_control(uuid,integer,boolean,text),studio_private.platform_registered_count(),
  studio_private.platform_gym_support(uuid),studio_private.platform_add_support_note(uuid,uuid,text),
  public.platform_identity_control(uuid,integer,boolean,text),public.platform_registered_count(),
  public.platform_gym_support(uuid),public.platform_add_support_note(uuid,uuid,text) to authenticated;

create or replace function studio_private.platform_user_directory(p_search text,p_status text,p_role text,p_gym text,p_page int)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid := studio_private.platform_actor('identity_directory');
  term text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search,'')));
  gym_slug text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_gym,'')));
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 101
    or p_status is null or p_status not in ('all','active','unverified','suspended')
    or p_role is null or p_role not in ('all','gym_admin','trainer','member')
    or pg_catalog.length(term)>100 or (gym_slug<>'' and
      (pg_catalog.length(gym_slug)>80 or gym_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
  then raise invalid_parameter_value; end if;

  -- Record the read without storing the search string, identity projection, or results.
  insert into studio_private.platform_audit(actor_id,action) values(actor,'identity_directory_viewed');
  return (
    with candidates as (
      select u.id,p.full_name,u.email,
        u.email_confirmed_at is not null as email_verified,
        coalesce(hold.suspended,false) as application_suspended,
        case when studio_private.platform_actor('identity_suspend') is not null
          and u.id<>actor and not exists(select from studio_private.platform_operators p where p.user_id=u.id)
          then coalesce(hold.revision,0) end as application_revision,
        case when hold.suspended or u.banned_until>pg_catalog.statement_timestamp() then 'suspended'
          when u.email_confirmed_at is null then 'unverified' else 'active' end as status
      from auth.users u left join public.profiles p on p.id=u.id
      left join lateral (select e.suspended,e.revision from studio_private.platform_identity_events e
        where e.user_id=u.id order by e.revision desc limit 1) hold on true
      where u.deleted_at is null and not u.is_anonymous
        and (term='' or pg_catalog.strpos(pg_catalog.lower(coalesce(p.full_name,'')),term)>0
          or pg_catalog.strpos(pg_catalog.lower(coalesce(u.email,'')),term)>0)
        and exists (
          select from public.gym_members m join public.gyms g on g.id=m.gym_id
          where m.user_id=u.id and (p_role='all' or m.role=p_role) and (gym_slug='' or g.slug=gym_slug)
        )
    ), page as (
      select * from candidates where p_status='all' or status=p_status
      order by pg_catalog.lower(coalesce(full_name,email,'')),id offset ((p_page-1)*20) limit 21
    )
    select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('memberships',
      (select coalesce(jsonb_agg(to_jsonb(m) order by m.gym_name,m.gym_id),'[]'::jsonb)
       from (select g.id as gym_id,g.name as gym_name,m.role,m.status,g.status as gym_status,
           case when studio_private.platform_actor('account_access') is not null and h.active then h.revision end as suspension_revision
         from public.gym_members m join public.gyms g on g.id=m.gym_id
         left join studio_private.platform_account_holds h on (h.gym_id,h.user_id)=(m.gym_id,m.user_id)
         where m.user_id=p.id
         order by g.name,g.id limit 12) m),
      'membership_count',(select count(*) from public.gym_members m where m.user_id=p.id))
      order by pg_catalog.lower(coalesce(p.full_name,p.email,'')),p.id),'[]'::jsonb)
    from page p
  );
end $$;


grant execute on function studio_private.application_identity_active(uuid) to studio_exercise_media_owner;
grant studio_exercise_media_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_exercise_media_owner;
set role studio_exercise_media_owner;
create or replace function studio_private.exercise_media_verify(p_gym uuid,p_id uuid,p_actor uuid,p_hash text,p_size int)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare asset studio_private.exercise_media%rowtype; staff_role text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_gym::text,18001));
  if not studio_private.application_identity_active(p_actor) then return false; end if;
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

reset role;
revoke create on schema studio_private from studio_exercise_media_owner;
revoke studio_exercise_media_owner from current_user;
