-- Keep the existing member RLS policies and grant only the directory projection and tenant filter.
-- Linked members retain the existing RLS allowance for their own active record.
grant select (gym_id, full_name, member_number, status) on table public.members to authenticated;
