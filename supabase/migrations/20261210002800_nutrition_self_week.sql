create function studio_private.nutrition_self_week(p_gym uuid,p_through date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member uuid; zone text; today date;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  select m.id into member from public.members m
    where m.gym_id=p_gym and m.user_id=studio_private.request_user_id() and m.status='active';
  if member is null then return null; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone coalesce(zone,'UTC'))::date;
  if p_through is null or not isfinite(p_through) or p_through>today or p_through<today-365 then raise invalid_parameter_value; end if;
  return (
    with week as (
      select d.day,d.meal,d.food,r.portion from studio_private.nutrition_diary d
      cross join lateral (
        select rev.portion,rev.voided from studio_private.nutrition_diary_revisions rev
        where (rev.gym_id,rev.entry_id)=(d.gym_id,d.id) order by rev.version desc limit 1
      ) r where (d.gym_id,d.member_id)=(p_gym,member) and d.day between p_through-6 and p_through and not r.voided
    )
    select jsonb_build_object('from',p_through-6,'through',p_through,'days_logged',count(distinct day),
      'totals',studio_private.nutrition_totals(coalesce(jsonb_agg(jsonb_build_object('meal',meal,'food',food,'portion',portion)), '[]')))
    from week
  );
end $$;
create function public.nutrition_self_week(p_gym uuid,p_through date) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.nutrition_self_week($1,$2) $$;
revoke all on function studio_private.nutrition_self_week(uuid,date),public.nutrition_self_week(uuid,date)
  from public,anon,authenticated,service_role;
grant execute on function studio_private.nutrition_self_week(uuid,date),public.nutrition_self_week(uuid,date) to authenticated;
grant studio_nutrition_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_nutrition_operator;
alter function studio_private.nutrition_self_week(uuid,date) owner to studio_nutrition_operator;
revoke create on schema studio_private from studio_nutrition_operator;
revoke studio_nutrition_operator from current_user;
