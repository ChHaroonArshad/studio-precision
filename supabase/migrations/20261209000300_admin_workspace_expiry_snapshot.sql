grant studio_member_directory_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_member_directory_reader;
set local role studio_member_directory_reader;
create or replace function studio_private.admin_member_overview(p_gym uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  zone text;
  today date;
  month_start timestamptz;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  month_start:=date_trunc('month',today::timestamp) at time zone zone;
  return (
    with active_terms as materialized (
      select t.id,t.member_id,m.full_name,t.plan_name,t.ends_before from public.membership_assignments t
      join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
      where t.gym_id=p_gym and m.status='active' and t.starts_on<=today and t.ends_before>today
    )
    select jsonb_build_object(
      'active_trainers',(select count(*) from public.gym_members where gym_id=p_gym and role='trainer' and status='active'),
      'active_members',(select count(*) from public.members where gym_id=p_gym and status='active'),
      'active_memberships',case when today is not null then (select count(distinct member_id) from active_terms) end,
      'expiring_memberships',case when today is not null then (select count(distinct member_id) from active_terms where ends_before<=today+14) end,
      'expired_memberships',case when today is not null then (
        select count(distinct t.member_id) from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
        where t.gym_id=p_gym and m.status='active' and t.ends_before<=today
          and not exists(select from active_terms a where a.member_id=t.member_id)
      ) end,
      'expiring_soon',coalesce((select jsonb_agg(to_jsonb(t) order by t.ends_before,t.id) from (
        select id,member_id,full_name,plan_name,ends_before from active_terms where ends_before<=today+14
        order by ends_before,id limit 5
      ) t),'[]'::jsonb),
      'registered_this_month',case when month_start is not null then (
        select count(*) from public.members where gym_id=p_gym and created_at>=month_start and created_at<=statement_timestamp()
      ) end,
      'recent_registrations',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc,m.id desc) from (
        select id,full_name,member_number,created_at from public.members where gym_id=p_gym
          order by created_at desc,id desc limit 5
      ) m),'[]'::jsonb),
      'popular_plans',coalesce((select jsonb_agg(to_jsonb(p) order by p.members desc,p.plan_name) from (
        select plan_name,count(distinct member_id) as members from active_terms group by plan_name order by members desc,plan_name limit 5
      ) p),'[]'::jsonb)
    )
  );
end $$;
reset role;
revoke create on schema studio_private from studio_member_directory_reader;
revoke studio_member_directory_reader from current_user;
