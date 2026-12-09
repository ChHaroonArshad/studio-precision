-- This view uses the existing platform reader and fresh MFA capability checks.
-- It deliberately does not query customer, financial, or linked Auth records.
grant select (created_at) on public.gyms to studio_platform_reader;

create function studio_private.platform_gym_detail(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if studio_private.platform_actor('overview') is null then raise insufficient_privilege; end if;
  return (
    select jsonb_build_object(
      'id',g.id,'name',g.name,'slug',g.slug,'status',g.status,'created_at',g.created_at,'updated_at',g.updated_at,
      'onboarding',case when p.gym_id is null then 'established'
        when p.completed_at is null then 'awaiting_admin' else 'complete' end,
      'memberships',(select count(*) from public.gym_members m where m.gym_id=g.id and m.status='active'),
      'initial_admin_email',case when studio_private.platform_actor('provision') is not null then (
        select i.email from studio_private.platform_invitations i
        where i.gym_id=g.id and i.accepted_at is not null order by i.accepted_at desc,i.id desc limit 1
      ) end,
      'activity',case when studio_private.platform_actor('audit') is not null then (
        select coalesce(jsonb_agg(to_jsonb(a) order by a.occurred_at desc,a.id desc),'[]'::jsonb)
        from (
          select id,action,reason_code,occurred_at from studio_private.platform_audit where gym_id=g.id
          order by occurred_at desc,id desc limit 20
        ) a
      ) else null end
    )
    from public.gyms g left join studio_private.platform_provisions p on p.gym_id=g.id
    where g.id=p_gym
  );
end
$$;

revoke all on function studio_private.platform_gym_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.platform_gym_detail(uuid) to authenticated;
grant studio_platform_reader to current_user with inherit false, set true;
grant create on schema studio_private to studio_platform_reader;
alter function studio_private.platform_gym_detail(uuid) owner to studio_platform_reader;
revoke create on schema studio_private from studio_platform_reader;
revoke studio_platform_reader from current_user;

create function public.platform_gym_detail(p_gym uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select studio_private.platform_gym_detail($1) $$;
revoke all on function public.platform_gym_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.platform_gym_detail(uuid) to authenticated;
