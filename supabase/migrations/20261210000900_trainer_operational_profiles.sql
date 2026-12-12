create table public.trainer_operational_profiles (
  gym_id uuid not null,
  trainer_id uuid not null,
  contact_email text,
  contact_phone text,
  specialty text,
  qualifications text,
  experience_years smallint,
  updated_at timestamptz not null default statement_timestamp(),
  primary key (gym_id,trainer_id),
  foreign key (gym_id,trainer_id) references public.gym_members(gym_id,user_id) on update restrict on delete restrict,
  check (contact_email is null or (length(contact_email)<=254 and contact_email=lower(contact_email) and
    contact_email ~ $email$^[^[:space:]@]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)+$$email$)),
  check (contact_phone is null or contact_phone ~ '^[+]?[0-9]{7,15}$'),
  check (specialty is null or (specialty=btrim(specialty) and length(specialty) between 1 and 120)),
  check (qualifications is null or (qualifications=btrim(qualifications) and length(qualifications) between 1 and 1000)),
  check (experience_years between 0 and 80)
);

alter table public.trainer_operational_profiles enable row level security;
revoke all on public.trainer_operational_profiles from public,anon,authenticated,service_role;
grant select (gym_id,trainer_id,contact_email,contact_phone,specialty,qualifications,experience_years,updated_at),
  insert (gym_id,trainer_id,contact_email,contact_phone,specialty,qualifications,experience_years),
  update (contact_email,contact_phone,specialty,qualifications,experience_years)
  on public.trainer_operational_profiles to authenticated;

create policy trainer_operational_profile_read on public.trainer_operational_profiles for select to authenticated
using (
  studio_private.has_active_gym_access(gym_id,'gym_admin')
  or (trainer_id=(select auth.uid()) and studio_private.has_active_gym_access(gym_id,'trainer'))
);

create policy trainer_operational_profile_insert on public.trainer_operational_profiles for insert to authenticated
with check (studio_private.has_active_gym_access(gym_id,'gym_admin') and exists(
  select from public.gym_members gm where (gm.gym_id,gm.user_id)=(trainer_operational_profiles.gym_id,trainer_id)
    and gm.role='trainer' and gm.status='active'
));

create policy trainer_operational_profile_update on public.trainer_operational_profiles for update to authenticated
using (studio_private.has_active_gym_access(gym_id,'gym_admin') and exists(
  select from public.gym_members gm where (gm.gym_id,gm.user_id)=(trainer_operational_profiles.gym_id,trainer_id)
    and gm.role='trainer' and gm.status='active'
))
with check (studio_private.has_active_gym_access(gym_id,'gym_admin') and exists(
  select from public.gym_members gm where (gm.gym_id,gm.user_id)=(trainer_operational_profiles.gym_id,trainer_id)
    and gm.role='trainer' and gm.status='active'
));

create trigger trainer_operational_profiles_touch before update on public.trainer_operational_profiles
for each row execute function studio_private.touch_updated_at();
