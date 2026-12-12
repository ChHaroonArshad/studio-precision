alter table studio_private.platform_operators drop constraint platform_operators_permissions_check,
  add constraint platform_operators_permissions_check check (
    cardinality(permissions) between 1 and 6 and array_position(permissions,null) is null
    and permissions <@ array['overview','provision','gym_status','audit','identity_directory','account_access']::text[]
    and permissions @> array['overview']::text[]
  );
alter table studio_private.platform_audit drop constraint platform_audit_action_check,
  add constraint platform_audit_action_check check(action in (
    'gym_provisioned','invitation_issued','invitation_cancelled','invitation_accepted',
    'gym_suspended','gym_restored','operator_bootstrapped','operator_revoked','operator_recovered',
    'operation_denied','identity_directory_viewed','account_suspended','account_restored'
  ));

-- The saved revision distinguishes a platform hold from a separate tenant membership change.
create table studio_private.platform_account_holds (
  gym_id uuid not null,
  user_id uuid not null,
  held_role text not null check (held_role in ('gym_admin','trainer','member')),
  hold_member_updated_at timestamptz not null,
  active boolean not null default true,
  revision integer not null default 1 check(revision>0),
  primary key(gym_id,user_id),
  foreign key(gym_id,user_id) references public.gym_members(gym_id,user_id) on delete restrict
);
alter table studio_private.platform_account_holds enable row level security;
revoke all on studio_private.platform_account_holds from public,anon,authenticated,service_role;
grant select(gym_id,user_id,held_role,hold_member_updated_at,active,revision),
  insert(gym_id,user_id,held_role,hold_member_updated_at),
  update(held_role,hold_member_updated_at,active,revision) on studio_private.platform_account_holds to studio_platform_writer;
grant select(user_id,role,updated_at),update(status) on public.gym_members to studio_platform_writer;
create policy platform_account_hold_writer on studio_private.platform_account_holds for all to studio_platform_writer
  using(studio_private.platform_actor('account_access') is not null)
  with check(studio_private.platform_actor('account_access') is not null);
create policy platform_account_membership_writer on public.gym_members for update to studio_platform_writer
  using(studio_private.platform_actor('account_access') is not null)
  with check(studio_private.platform_actor('account_access') is not null);

create role studio_platform_target_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_platform_target_reader to current_user with inherit false,set true;
grant usage on schema studio_private to studio_platform_target_reader;
grant select(user_id) on studio_private.platform_operators to studio_platform_target_reader;
create policy platform_protected_target_read on studio_private.platform_operators for select to studio_platform_target_reader using(true);
grant create on schema studio_private to studio_platform_target_reader;
set role studio_platform_target_reader;
create function studio_private.protected_platform_target(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from studio_private.platform_operators where user_id=p_user)
$$;
revoke all on function studio_private.protected_platform_target(uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.protected_platform_target(uuid) to studio_platform_writer;
reset role;
revoke create on schema studio_private from studio_platform_target_reader;
revoke studio_platform_target_reader from current_user;

grant studio_platform_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_platform_writer;
set role studio_platform_writer;
create function studio_private.platform_account_access(p_gym uuid,p_user uuid,p_suspend boolean,p_expected integer,p_reason text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid; membership record; hold record; version timestamptz;
  claims jsonb:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
begin
  perform studio_private.platform_lock();
  actor:=studio_private.platform_actor('account_access');
  if actor is null or studio_private.platform_actor('identity_directory') is null then raise insufficient_privilege; end if;
  if not exists(
    select from jsonb_array_elements(case when jsonb_typeof(claims->'amr')='array' then claims->'amr' else '[]'::jsonb end) m(entry)
    where m.entry->>'method'='totp' and case when jsonb_typeof(m.entry->'timestamp')='number'
      then (m.entry->>'timestamp')::numeric between extract(epoch from statement_timestamp())-600
        and extract(epoch from statement_timestamp())+30 else false end
  ) then return 'step_up'; end if;
  if p_gym is null or p_user is null or p_suspend is null or p_reason is null
    or (p_suspend and (p_reason not in ('client_request','policy_review') or p_expected is not null))
    or (not p_suspend and (p_reason<>'access_restored' or p_expected is null or p_expected<1)) then return 'invalid'; end if;
  if p_user=actor or studio_private.protected_platform_target(p_user) then return 'protected'; end if;
  select gm.role,gm.status,gm.updated_at into membership from public.gym_members gm
    where (gm.gym_id,gm.user_id)=(p_gym,p_user) for update;
  if not found then return 'unavailable'; end if;
  select active,revision,held_role,hold_member_updated_at into hold
    from studio_private.platform_account_holds where (gym_id,user_id)=(p_gym,p_user);
  if p_suspend then
    if membership.status<>'active' or coalesce(hold.active,false) then return 'stale'; end if;
    if membership.role='gym_admin' and not exists(select from public.gym_members gm
      where gm.gym_id=p_gym and gm.user_id<>p_user and gm.role='gym_admin' and gm.status='active') then return 'last_admin'; end if;
    update public.gym_members set status='revoked' where (gym_id,user_id)=(p_gym,p_user)
      returning updated_at into version;
    insert into studio_private.platform_account_holds(gym_id,user_id,held_role,hold_member_updated_at)
      values(p_gym,p_user,membership.role,version)
    on conflict(gym_id,user_id) do update set held_role=excluded.held_role,hold_member_updated_at=excluded.hold_member_updated_at,
      active=true,revision=studio_private.platform_account_holds.revision+1;
  else
    if not coalesce(hold.active,false) or hold.revision<>p_expected
      or membership.status<>'revoked' or membership.role<>hold.held_role or membership.updated_at<>hold.hold_member_updated_at
      then return 'stale'; end if;
    update public.gym_members set status='active' where (gym_id,user_id)=(p_gym,p_user);
    update studio_private.platform_account_holds set active=false,revision=revision+1 where (gym_id,user_id)=(p_gym,p_user);
  end if;
  insert into studio_private.platform_audit(actor_id,gym_id,target_id,action,reason_code)
    values(actor,p_gym,p_user,case when p_suspend then 'account_suspended' else 'account_restored' end,p_reason);
  return 'updated';
end $$;
reset role;
revoke create on schema studio_private from studio_platform_writer;
revoke studio_platform_writer from current_user;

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
        case when u.banned_until>pg_catalog.statement_timestamp() then 'suspended'
          when u.email_confirmed_at is null then 'unverified' else 'active' end as status
      from auth.users u left join public.profiles p on p.id=u.id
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

create function public.platform_account_access(p_gym uuid,p_user uuid,p_suspend boolean,p_expected integer,p_reason text) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.platform_account_access($1,$2,$3,$4,$5) $$;
revoke all on function public.platform_account_access(uuid,uuid,boolean,integer,text),
  studio_private.platform_account_access(uuid,uuid,boolean,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.platform_account_access(uuid,uuid,boolean,integer,text),
  studio_private.platform_account_access(uuid,uuid,boolean,integer,text) to authenticated;
