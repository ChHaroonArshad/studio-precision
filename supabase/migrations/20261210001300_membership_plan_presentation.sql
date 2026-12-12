-- The existing Gym Admin row policy also governs catalogue presentation updates.
-- Purchased terms already snapshot the plan name when a term is assigned.
grant update(name,description) on public.membership_plans to authenticated;
