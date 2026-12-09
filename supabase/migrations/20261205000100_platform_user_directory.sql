-- Existing operators receive no new capability. The trusted, audited
-- platform_operator_maintenance workflow remains the only assignment path.
alter table studio_private.platform_operators
  drop constraint platform_operators_permissions_check,
  add constraint platform_operators_permissions_check check (
    pg_catalog.cardinality(permissions) between 1 and 5
    and pg_catalog.array_position(permissions,null) is null
    and permissions <@ array['overview','provision','gym_status','audit','identity_directory']::text[]
    and permissions @> array['overview']::text[]
  );

alter table studio_private.platform_audit drop constraint platform_audit_action_check,
  add constraint platform_audit_action_check check (action in (
    'gym_provisioned','invitation_issued','invitation_cancelled','invitation_accepted',
    'gym_suspended','gym_restored','operator_bootstrapped','operator_revoked','operator_recovered',
    'operation_denied','identity_directory_viewed'
  ));

-- As with platform_identity(), the managed Auth columns are read by the trusted
-- migration owner. No API role receives managed Auth grants or direct access.
create function studio_private.platform_user_directory(p_search text,p_status text,p_role text,p_gym text,p_page int)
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
       from (select g.id as gym_id,g.name as gym_name,m.role,m.status,g.status as gym_status
         from public.gym_members m join public.gyms g on g.id=m.gym_id where m.user_id=p.id
         order by g.name,g.id limit 12) m),
      'membership_count',(select count(*) from public.gym_members m where m.user_id=p.id))
      order by pg_catalog.lower(coalesce(p.full_name,p.email,'')),p.id),'[]'::jsonb)
    from page p
  );
end $$;

revoke all on function studio_private.platform_user_directory(text,text,text,text,int) from public,anon,authenticated,service_role;
grant execute on function studio_private.platform_user_directory(text,text,text,text,int) to authenticated;
create function public.platform_user_directory(p_search text,p_status text,p_role text,p_gym text,p_page int)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select studio_private.platform_user_directory($1,$2,$3,$4,$5)
$$;
revoke all on function public.platform_user_directory(text,text,text,text,int) from public,anon,authenticated,service_role;
grant execute on function public.platform_user_directory(text,text,text,text,int) to authenticated;
