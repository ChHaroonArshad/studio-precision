create table public.membership_plans (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on update restrict on delete restrict,
  name text not null check (
    pg_catalog.char_length(name) between 1 and 100
    and name = pg_catalog.btrim(name)
    and name !~ '[[:cntrl:]]'
  ),
  description text check (pg_catalog.char_length(description) between 1 and 1000),
  duration_months smallint not null check (duration_months between 1 and 60),
  price_minor bigint not null check (price_minor between 1 and 999999999999),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  currency_minor_digits smallint not null constraint membership_plans_currency_precision check (
    -- ISO 4217 List One, SIX, 2026-09-17, limited to currencies supported by Gym Settings.
    currency_minor_digits = case
      when currency in ('BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF') then 0
      when currency in ('BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND') then 3
      else 2
    end
  ),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default pg_catalog.statement_timestamp(),
  updated_at timestamptz not null default pg_catalog.statement_timestamp()
);

create unique index membership_plans_active_gym_name_key
  on public.membership_plans (gym_id, pg_catalog.lower(pg_catalog.btrim(name)))
  where status = 'active';
create index membership_plans_gym_catalogue_idx on public.membership_plans (gym_id, name, id);

alter table public.membership_plans enable row level security;
revoke all on table public.membership_plans from public, anon, authenticated, service_role;

create policy membership_plans_admin_select on public.membership_plans
  for select to authenticated using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create policy membership_plans_admin_insert on public.membership_plans
  for insert to authenticated with check (
    studio_private.has_active_gym_access(gym_id, 'gym_admin')
    and exists (
      select from public.gym_settings as settings
      where settings.gym_id = membership_plans.gym_id and settings.currency = membership_plans.currency
    )
  );

create policy membership_plans_admin_update_status on public.membership_plans
  for update to authenticated
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

-- Advance the edit token even when successive updates share a statement timestamp.
create function studio_private.touch_membership_plan_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  new.updated_at := greatest(pg_catalog.clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$function$;

revoke all on function studio_private.touch_membership_plan_updated_at()
  from public, anon, authenticated, service_role;

create trigger membership_plans_touch_updated_at before update on public.membership_plans
  for each row execute function studio_private.touch_membership_plan_updated_at();
