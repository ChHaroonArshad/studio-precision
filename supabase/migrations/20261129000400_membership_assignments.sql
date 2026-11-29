create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

alter table public.members add constraint members_gym_id_key unique (gym_id, id);
alter table public.membership_plans add constraint membership_plans_gym_id_key unique (gym_id, id);

create table public.membership_assignments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  plan_id uuid not null,
  previous_id uuid,
  starts_on date not null check (starts_on >= date '0001-01-01'),
  plan_name text not null check (pg_catalog.char_length(plan_name) between 1 and 100),
  duration_months smallint not null check (duration_months between 1 and 60),
  price_minor bigint not null check (price_minor between 1 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  currency_minor_digits smallint not null check (currency_minor_digits between 0 and 3),
  ends_before date generated always as
    ((starts_on + pg_catalog.make_interval(months => duration_months::integer))::date) stored not null,
  created_at timestamptz not null default pg_catalog.statement_timestamp(),
  constraint membership_assignment_date_bounds check (ends_before > starts_on and ends_before <= date '9999-12-31'),
  constraint membership_assignment_identity unique (gym_id, member_id, id),
  -- One first term and one successor per predecessor, even when competing dates do not overlap.
  constraint membership_assignment_one_successor unique nulls not distinct (gym_id, member_id, previous_id),
  constraint membership_assignment_member_fk foreign key (gym_id, member_id)
    references public.members (gym_id, id) on update restrict on delete restrict,
  constraint membership_assignment_plan_fk foreign key (gym_id, plan_id)
    references public.membership_plans (gym_id, id) on update restrict on delete restrict,
  constraint membership_assignment_previous_fk foreign key (gym_id, member_id, previous_id)
    references public.membership_assignments (gym_id, member_id, id) on update restrict on delete restrict,
  constraint membership_assignment_no_overlap exclude using gist (
    gym_id with =, member_id with =, pg_catalog.daterange(starts_on, ends_before, '[)') with &&
  )
);
create index membership_assignment_timeline on public.membership_assignments (gym_id, member_id, starts_on desc);
create index membership_assignment_plan on public.membership_assignments (gym_id, plan_id);
alter table public.membership_assignments enable row level security;
revoke all on public.membership_assignments from public, anon, authenticated, service_role;
grant select (id, gym_id, member_id, previous_id, starts_on, ends_before, plan_name,
  duration_months, price_minor, currency, currency_minor_digits) on public.membership_assignments to authenticated;

-- Only the private operation can insert. Its owner has no login, source-table
-- write privileges, or RLS bypass.
create role studio_membership_assignment_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_membership_assignment_writer to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_membership_assignment_writer;
grant select (gym_id, id, status) on public.members to studio_membership_assignment_writer;
grant select (gym_id, id, status, name, duration_months, price_minor, currency, currency_minor_digits)
  on public.membership_plans to studio_membership_assignment_writer;
grant select (gym_id) on public.gym_settings to studio_membership_assignment_writer;
grant select (id, gym_id, member_id, starts_on, ends_before),
  insert (gym_id, member_id, plan_id, previous_id, starts_on, plan_name, duration_months, price_minor, currency, currency_minor_digits)
  on public.membership_assignments to studio_membership_assignment_writer;

grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid, text) to studio_membership_assignment_writer;
revoke studio_tenant_policy_reader from current_user;

create policy assignment_writer_active_member on public.members for select to studio_membership_assignment_writer
  using (status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy assignment_writer_active_plan on public.membership_plans for select to studio_membership_assignment_writer
  using (status = 'active' and studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy assignment_writer_configured_gym on public.gym_settings for select to studio_membership_assignment_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy membership_assignment_admin_read on public.membership_assignments
  for select to authenticated, studio_membership_assignment_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy membership_assignment_writer_insert on public.membership_assignments
  for insert to studio_membership_assignment_writer
  with check (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create function studio_private.append_membership_assignment(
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
     duration_months, price_minor, currency, currency_minor_digits)
  select member.gym_id, member.id, plan.id, latest_id, p_starts_on, plan.name,
    plan.duration_months, plan.price_minor, plan.currency, plan.currency_minor_digits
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

revoke all on function studio_private.append_membership_assignment(uuid, uuid, uuid, date, uuid)
  from public, anon, authenticated, service_role;
grant execute on function studio_private.append_membership_assignment(uuid, uuid, uuid, date, uuid) to authenticated;
grant create on schema studio_private to studio_membership_assignment_writer;
alter function studio_private.append_membership_assignment(uuid, uuid, uuid, date, uuid)
  owner to studio_membership_assignment_writer;
revoke create on schema studio_private from studio_membership_assignment_writer;
revoke studio_membership_assignment_writer from current_user;

create function public.append_membership_assignment(
  p_gym_id uuid, p_member_id uuid, p_plan_id uuid, p_starts_on date, p_expected_latest_id uuid
)
returns uuid
language sql
volatile
security invoker
set search_path = ''
as $function$
  select studio_private.append_membership_assignment($1, $2, $3, $4, $5);
$function$;
revoke all on function public.append_membership_assignment(uuid, uuid, uuid, date, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.append_membership_assignment(uuid, uuid, uuid, date, uuid) to authenticated;
