-- PostgreSQL locks the referenced settings key when inserting a plan. Changing
-- that key conflicts with the insert and fails if any plan still references it.
alter table public.gym_settings
  add constraint gym_settings_gym_currency_key unique (gym_id, currency);

alter table public.membership_plans
  add constraint membership_plans_gym_currency_fkey
  foreign key (gym_id, currency) references public.gym_settings (gym_id, currency)
  on update no action on delete no action not deferrable;

-- Open catalogue access only once the currency constraint is in place.
grant select (id, gym_id, name, description, duration_months, price_minor, currency, currency_minor_digits, status, updated_at)
  on table public.membership_plans to authenticated;
grant insert (gym_id, name, description, duration_months, price_minor, currency, currency_minor_digits, status)
  on table public.membership_plans to authenticated;
grant update (status) on table public.membership_plans to authenticated;
