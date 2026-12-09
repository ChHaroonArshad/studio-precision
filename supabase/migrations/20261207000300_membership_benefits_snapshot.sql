create function studio_private.valid_membership_benefits(p_items text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select p_items is null or (
    cardinality(p_items)<=8 and coalesce(array_ndims(p_items),1)=1 and not exists (
      select 1 from unnest(p_items) item
      where item is null or item<>btrim(item) or char_length(item) not between 1 and 160 or item ~ '[[:cntrl:]]'
    )
  )
$$;
revoke all on function studio_private.valid_membership_benefits(text[]) from public,anon,authenticated,service_role;
grant execute on function studio_private.valid_membership_benefits(text[]) to authenticated,studio_membership_assignment_writer;
alter table public.membership_plans add column benefits text[]
  check (studio_private.valid_membership_benefits(benefits));
alter table public.membership_plans alter column benefits set default '{}'::text[];
alter table public.membership_assignments add column purchased_benefits text[]
  check (studio_private.valid_membership_benefits(purchased_benefits));
grant select (benefits),insert (benefits) on public.membership_plans to authenticated;
grant select (benefits) on public.membership_plans to studio_membership_assignment_writer;
grant select (purchased_benefits) on public.membership_assignments to authenticated;

grant insert (purchased_benefits) on public.membership_assignments to studio_membership_assignment_writer;

-- Copy benefits in the same INSERT SELECT that verifies plan eligibility and copies its other terms.
grant studio_membership_assignment_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_membership_assignment_writer;
set local role studio_membership_assignment_writer;
create or replace function studio_private.append_membership_assignment(
  p_gym_id uuid, p_member_id uuid, p_plan_id uuid, p_starts_on date, p_expected_latest_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  latest_id uuid;
  latest_end date;
  saved_id uuid;
begin
  if not studio_private.has_active_gym_access(p_gym_id, 'gym_admin') then
    raise exception 'Membership assignment access denied' using errcode = '42501';
  end if;
  if p_starts_on is null or p_starts_on not between date '0001-01-01' and date '9999-12-31' then
    raise exception 'Invalid membership start' using errcode = '22023';
  end if;

  select assignment.id, assignment.ends_before into latest_id, latest_end
    from public.membership_assignments as assignment
    where assignment.gym_id = p_gym_id and assignment.member_id = p_member_id
    order by assignment.starts_on desc limit 1;
  if latest_id is distinct from p_expected_latest_id then
    raise exception 'Membership timeline changed' using errcode = 'PT409';
  end if;
  if p_starts_on < latest_end then
    raise exception 'Membership begins before the last term ends' using errcode = '23P01';
  end if;

  -- Recheck eligibility at the insert snapshot and copy authoritative plan terms.
  insert into public.membership_assignments
    (gym_id, member_id, plan_id, previous_id, starts_on, plan_name,
     duration_months, price_minor, currency, currency_minor_digits, purchased_benefits)
  select member.gym_id, member.id, plan.id, latest_id, p_starts_on, plan.name,
    plan.duration_months, plan.price_minor, plan.currency, plan.currency_minor_digits, plan.benefits
  from public.members as member
  join public.membership_plans as plan on plan.gym_id = member.gym_id and plan.id = p_plan_id
  join public.gym_settings as settings on settings.gym_id = member.gym_id
  where member.gym_id = p_gym_id and member.id = p_member_id
    and member.status = 'active' and plan.status = 'active'
  returning id into saved_id;
  if not found then
    raise exception 'An active member, active plan, and configured gym are required' using errcode = 'PT422';
  end if;
  return saved_id;
end;
$function$;
reset role;
revoke create on schema studio_private from studio_membership_assignment_writer;
revoke studio_membership_assignment_writer from current_user;
