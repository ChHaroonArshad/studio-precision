grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set local role studio_payment_operator;

create function studio_private.admin_payment_history(
  p_gym uuid,p_search text,p_from date,p_to date,p_method text,p_status text,p_sort text,p_offset integer
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare needle text:=lower(left(btrim(coalesce(p_search,'')),120));
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if (p_from is not null and (not isfinite(p_from) or p_from<date '0001-01-01'))
    or (p_to is not null and (not isfinite(p_to) or p_to>date '9999-12-31'))
    or (p_from is not null and p_to is not null and p_from>p_to)
    or p_method is null or p_method not in ('all','cash','bank_transfer','online')
    or p_status is null or p_status not in ('all','recorded','reversed','reversal')
    or p_sort is null or p_sort not in ('newest','oldest')
    or p_offset is null or p_offset not between 0 and 1200 then raise invalid_parameter_value; end if;

  return jsonb_build_object('obligations','[]'::jsonb,'entries',(
    select coalesce(jsonb_agg(to_jsonb(q) - 'recorded_at' order by
      case when p_sort='oldest' then q.recorded_at end asc,
      case when p_sort='newest' then q.recorded_at end desc,q.id),'[]') from (
      select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
        e.recorded_on,e.recorded_at,a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,
        case when e.reversal_of is not null then 'reversal' when r.id is not null then 'reversed' else 'recorded' end as status
      from public.payment_entries e join public.membership_assignments a
        on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
      join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id)
      left join public.payment_entries r on (r.gym_id,r.member_id,r.obligation_id,r.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id)
      where e.gym_id=p_gym and (p_from is null or e.recorded_on>=p_from) and (p_to is null or e.recorded_on<=p_to)
        and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
        and (p_method='all' or e.method=p_method)
        and (p_status='all' or p_status='recorded' and e.reversal_of is null and r.id is null
          or p_status='reversed' and r.id is not null or p_status='reversal' and e.reversal_of is not null)
      order by case when p_sort='oldest' then e.recorded_at end asc,
        case when p_sort='newest' then e.recorded_at end desc,e.id limit 13 offset p_offset
    ) q));
end $$;

revoke all on function studio_private.admin_payment_history(uuid,text,date,date,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.admin_payment_history(uuid,text,date,date,text,text,text,integer) to authenticated;
reset role;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;

create function public.admin_payment_history(
  p_gym uuid,p_search text,p_from date,p_to date,p_method text,p_status text,p_sort text,p_offset integer
) returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.admin_payment_history($1,$2,$3,$4,$5,$6,$7,$8)
$$;
revoke all on function public.admin_payment_history(uuid,text,date,date,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_payment_history(uuid,text,date,date,text,text,text,integer) to authenticated;
