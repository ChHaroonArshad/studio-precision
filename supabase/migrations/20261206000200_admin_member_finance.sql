-- One ledger calculation for both Admin profile balances and individual terms.
create function studio_private.recognized_term_totals(p_gym uuid,p_member uuid,p_terms uuid[])
returns table(term_id uuid,currency text,digits smallint,billed numeric,paid numeric,outstanding numeric)
language sql stable security invoker set search_path='' as $$
  select t.id,t.currency,t.currency_minor_digits,t.price_minor::numeric,
    coalesce(sum(case when e.reversal_of is null then e.amount_minor else -e.amount_minor end),0),
    t.price_minor-coalesce(sum(case when e.reversal_of is null then e.amount_minor else -e.amount_minor end),0)
  from studio_private.billing_obligations o
  join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(o.gym_id,o.member_id,o.term_id)
  left join public.payment_entries e on (e.gym_id,e.member_id,e.obligation_id)=(o.gym_id,o.member_id,o.term_id)
  where o.gym_id=p_gym and (p_member is null or o.member_id=p_member)
    and (p_terms is null or o.term_id=any(p_terms))
  group by t.id,t.currency,t.currency_minor_digits,t.price_minor
$$;
revoke all on function studio_private.recognized_term_totals(uuid,uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function studio_private.recognized_term_totals(uuid,uuid,uuid[]) to studio_payment_operator;

grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set local role studio_payment_operator;
create or replace function studio_private.membership_term_balance(p_gym uuid,p_term uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return (
    select jsonb_build_object('recognized',b.term_id is not null,'due_minor',b.billed::text,
      'paid_minor',b.paid::text,'outstanding_minor',b.outstanding::text)
    from public.membership_assignments t
    left join studio_private.recognized_term_totals(p_gym,null,array[p_term]) b on b.term_id=t.id
    where t.gym_id=p_gym and t.id=p_term
  );
end $$;
reset role;

create function studio_private.admin_member_finance(p_gym uuid,p_member uuid,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or p_member is null then raise invalid_parameter_value; end if;
  if not exists(select from public.members where gym_id=p_gym and id=p_member) then return null; end if;
  return jsonb_build_object(
    'balances',(select coalesce(jsonb_agg(to_jsonb(q) order by q.currency,q.digits),'[]'::jsonb) from (
      select b.currency,b.digits,sum(b.billed)::text as billed,sum(b.paid)::text as paid,sum(b.outstanding)::text as outstanding
      from studio_private.recognized_term_totals(p_gym,p_member,null) b group by b.currency,b.digits
    ) q),
    'entries',(select coalesce(jsonb_agg(to_jsonb(q) order by q.recorded_at desc,q.id),'[]'::jsonb) from (
      select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,
        e.recorded_on,e.recorded_at,e.timezone,t.plan_name,t.currency,t.currency_minor_digits,
        (select r.id from public.payment_entries r
          where (r.gym_id,r.member_id,r.obligation_id,r.reversal_of)=(e.gym_id,e.member_id,e.obligation_id,e.id) limit 1) as reversed_by
      from public.payment_entries e join public.membership_assignments t
        on (t.gym_id,t.member_id,t.id)=(e.gym_id,e.member_id,e.obligation_id)
      where e.gym_id=p_gym and e.member_id=p_member
      order by e.recorded_at desc,e.id offset ((p_page-1)*12) limit 13
    ) q)
  );
end $$;
alter function studio_private.admin_member_finance(uuid,uuid,integer) owner to studio_payment_operator;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;
create function public.admin_member_finance(p_gym uuid,p_member uuid,p_page integer) returns jsonb
language sql stable security invoker set search_path='' as $$select studio_private.admin_member_finance($1,$2,$3)$$;
revoke all on function public.admin_member_finance(uuid,uuid,integer),studio_private.admin_member_finance(uuid,uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_member_finance(uuid,uuid,integer),studio_private.admin_member_finance(uuid,uuid,integer)
  to authenticated;
