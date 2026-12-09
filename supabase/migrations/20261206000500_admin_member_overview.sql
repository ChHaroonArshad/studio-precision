create function studio_private.admin_member_overview(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  zone text;
  today date;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  return jsonb_build_object(
    'active_trainers',(select count(*) from public.gym_members where gym_id=p_gym and role='trainer' and status='active'),
    'active_memberships',case when today is not null then (
      select count(*) from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
      where t.gym_id=p_gym and m.status='active' and t.starts_on<=today and t.ends_before>today
    ) end,
    'expiring_memberships',case when today is not null then (
      select count(*) from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
      where t.gym_id=p_gym and m.status='active' and t.starts_on<=today and t.ends_before>today and t.ends_before<=today+14
    ) end
  );
end $$;

grant studio_member_directory_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_member_directory_reader;
alter function studio_private.admin_member_overview(uuid) owner to studio_member_directory_reader;
revoke create on schema studio_private from studio_member_directory_reader;
revoke studio_member_directory_reader from current_user;

create function public.admin_member_overview(p_gym uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.admin_member_overview($1)
$$;
revoke all on function public.admin_member_overview(uuid),studio_private.admin_member_overview(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_member_overview(uuid),studio_private.admin_member_overview(uuid)
  to authenticated;
