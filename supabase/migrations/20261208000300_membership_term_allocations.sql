grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set local role studio_payment_operator;

create function studio_private.admin_term_allocations(p_gym uuid,p_term uuid,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 then raise invalid_parameter_value; end if;
  if not exists(select from public.membership_assignments t where (t.gym_id,t.id)=(p_gym,p_term)) then return null; end if;
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.recorded_at desc,q.id),'[]'::jsonb) from (
    select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
      e.recorded_on,e.recorded_at,e.timezone,t.plan_name,t.currency,t.currency_minor_digits,
      (select r.id from public.payment_entries r
        where (r.gym_id,r.member_id,r.obligation_id,r.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id) limit 1) as reversed_by
    from public.membership_assignments t join public.payment_entries e
      on (e.gym_id,e.member_id,e.obligation_id)=(t.gym_id,t.member_id,t.id)
    where (t.gym_id,t.id)=(p_gym,p_term)
    order by e.recorded_at desc,e.id offset ((p_page-1)*12) limit 13
  ) q);
end $$;
revoke all on function studio_private.admin_term_allocations(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function studio_private.admin_term_allocations(uuid,uuid,integer) to authenticated;
reset role;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;

create function public.admin_term_allocations(p_gym uuid,p_term uuid,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$select studio_private.admin_term_allocations($1,$2,$3)$$;
revoke all on function public.admin_term_allocations(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_term_allocations(uuid,uuid,integer) to authenticated;
