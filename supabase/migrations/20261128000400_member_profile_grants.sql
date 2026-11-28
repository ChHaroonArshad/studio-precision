-- The existing member RLS policies govern these column permissions.
grant select (id, created_at, updated_at) on table public.members to authenticated;
grant update (full_name) on table public.members to authenticated;
