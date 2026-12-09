-- An account profile is global to the signed-in identity, independent of gym access.
-- Reuse the existing principal check to deny anonymous Auth and recovery sessions.
grant execute on function studio_private.request_user_id() to authenticated;

alter table public.profiles alter column id set default auth.uid();
alter policy profiles_self_select on public.profiles
  using (id = (select studio_private.request_user_id()));
alter policy profiles_self_update on public.profiles
  using (id = (select studio_private.request_user_id()))
  with check (id = (select studio_private.request_user_id()));
create policy profiles_self_insert on public.profiles
  for insert to authenticated with check (id = (select studio_private.request_user_id()));

grant select (id, full_name, phone),
      insert (full_name, phone),
      update (full_name, phone)
  on public.profiles to authenticated;
