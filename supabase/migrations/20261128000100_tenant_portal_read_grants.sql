-- The tenant foundation enables RLS before these columns become readable.
grant select (gym_id, user_id, role, status) on table public.gym_members to authenticated;
grant select (id, name, status) on table public.gyms to authenticated;
