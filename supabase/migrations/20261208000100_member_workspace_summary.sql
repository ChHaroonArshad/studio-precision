grant select (gym_id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_class_operator;
create policy member_workspace_trainer on public.trainer_assignments for select to studio_class_operator using (
  ended_at is null and studio_private.has_active_gym_access(gym_id,'member') and exists (
    select 1 from public.members m where (m.gym_id,m.id)=(trainer_assignments.gym_id,trainer_assignments.member_id)
      and m.status='active' and m.user_id=(select studio_private.request_user_id())
  )
);

create function studio_private.member_workspace_schedule(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare customer uuid;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  select id into customer from public.members
    where gym_id=p_gym and user_id=(select studio_private.request_user_id()) and status='active';
  return jsonb_build_object('linked',customer is not null,
    'trainer',(select jsonb_build_object('name',p.full_name)
      from public.trainer_assignments a
      join public.gym_members gm on (gm.gym_id,gm.user_id)=(a.gym_id,a.trainer_id)
        and gm.status='active' and gm.role='trainer'
      left join public.profiles p on p.id=gm.user_id
      where a.gym_id=p_gym and a.member_id=customer and a.ended_at is null),
    'bookings',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at,s.id) from (
      select s.id,s.title,s.instructor,s.starts_at,s.timezone
      from public.class_bookings b join public.class_sessions s on (s.gym_id,s.id)=(b.gym_id,b.session_id)
      where b.gym_id=p_gym and b.member_id=customer and b.cancelled_at is null and s.cancelled_at is null
        and s.starts_at>statement_timestamp()
      order by s.starts_at,s.id limit 3
    ) s),'[]'::jsonb));
end $$;

create function studio_private.member_workspace_balance(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare customer uuid;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  select id into customer from public.members
    where gym_id=p_gym and user_id=(select studio_private.request_user_id()) and status='active';
  if customer is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(b) order by b.currency,b.digits) from (
    select t.currency,t.digits,sum(t.outstanding)::text as outstanding
    from studio_private.recognized_term_totals(p_gym,customer,null) t
    group by t.currency,t.digits having sum(t.outstanding)>0
  ) b),'[]'::jsonb);
end $$;

grant studio_class_operator,studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_class_operator,studio_payment_operator;
alter function studio_private.member_workspace_schedule(uuid) owner to studio_class_operator;
alter function studio_private.member_workspace_balance(uuid) owner to studio_payment_operator;
revoke create on schema studio_private from studio_class_operator,studio_payment_operator;
revoke studio_class_operator,studio_payment_operator from current_user;

create function public.member_workspace_schedule(p_gym uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.member_workspace_schedule($1) $$;
create function public.member_workspace_balance(p_gym uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.member_workspace_balance($1) $$;
revoke all on function public.member_workspace_schedule(uuid),studio_private.member_workspace_schedule(uuid),
  public.member_workspace_balance(uuid),studio_private.member_workspace_balance(uuid) from public,anon,authenticated,service_role;
grant execute on function public.member_workspace_schedule(uuid),studio_private.member_workspace_schedule(uuid),
  public.member_workspace_balance(uuid),studio_private.member_workspace_balance(uuid) to authenticated;
