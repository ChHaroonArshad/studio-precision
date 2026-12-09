-- The existing billing RLS and role provide the same ledger rows as the billing
-- workspace. This projection is specific to one authorized membership term.
create function studio_private.membership_term_balance(p_gym uuid,p_term uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return (
    select jsonb_build_object(
      'recognized',o.term_id is not null,
      'due_minor',case when o.term_id is not null then t.price_minor::text end,
      'paid_minor',case when o.term_id is not null then paid.amount::text end,
      'outstanding_minor',case when o.term_id is not null then (t.price_minor-paid.amount)::text end
    )
    from public.membership_assignments t
    left join studio_private.billing_obligations o on (o.gym_id,o.member_id,o.term_id)=(t.gym_id,t.member_id,t.id)
    cross join lateral (
      select coalesce(sum(case when e.reversal_of is null then e.amount_minor else -e.amount_minor end),0) as amount
      from public.payment_entries e where (e.gym_id,e.member_id,e.obligation_id)=(t.gym_id,t.member_id,t.id)
    ) paid
    where t.gym_id=p_gym and t.id=p_term
  );
end $$;
grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
alter function studio_private.membership_term_balance(uuid,uuid) owner to studio_payment_operator;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;
create function public.membership_term_balance(p_gym uuid,p_term uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select studio_private.membership_term_balance($1,$2)$$;
revoke all on function public.membership_term_balance(uuid,uuid),studio_private.membership_term_balance(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.membership_term_balance(uuid,uuid),studio_private.membership_term_balance(uuid,uuid)
  to authenticated;
