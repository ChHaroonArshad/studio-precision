-- The existing members_admin_insert_walk_in policy still governs every insert.
grant insert (gym_id, member_number, full_name) on table public.members to authenticated;
