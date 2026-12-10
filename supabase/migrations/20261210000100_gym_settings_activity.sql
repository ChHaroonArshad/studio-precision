-- Record changed categories, rather than previous contact or financial values.
create table studio_private.gym_settings_activity (
  gym_id uuid not null references public.gyms(id) on delete restrict,
  saved_at timestamptz not null,
  actor_id uuid not null,
  changed_fields text[] not null check (
    cardinality(changed_fields) between 1 and 4 and array_position(changed_fields, null) is null
    and changed_fields <@ array['display_name','timezone','currency','opening_hours']::text[]
  ),
  primary key(gym_id, saved_at)
);

alter table studio_private.gym_settings_activity enable row level security;
revoke all on studio_private.gym_settings_activity from public, anon, authenticated, service_role;
grant insert(gym_id,saved_at,actor_id,changed_fields), select(gym_id,saved_at,changed_fields)
  on studio_private.gym_settings_activity to studio_gym_settings_writer;
grant select(name) on public.gyms to studio_gym_settings_writer;
grant select(timezone,currency,opening_hours) on public.gym_settings to studio_gym_settings_writer;

grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id() to studio_gym_settings_writer;
revoke studio_tenant_policy_reader from current_user;

create policy gym_settings_activity_read on studio_private.gym_settings_activity for select to studio_gym_settings_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy gym_settings_activity_append on studio_private.gym_settings_activity for insert to studio_gym_settings_writer
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin') and actor_id = (select studio_private.request_user_id()));

grant studio_gym_settings_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_gym_settings_writer;
set role studio_gym_settings_writer;

create or replace function studio_private.save_gym_settings(
  p_gym_id uuid, p_name text, p_timezone text, p_currency text, p_opening_hours jsonb, p_expected_updated_at timestamptz
)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare
  old_name text;
  old_timezone text;
  old_currency text;
  old_hours jsonb;
  saved timestamptz;
  changes text[];
begin
  if not studio_private.has_active_gym_access(p_gym_id,'gym_admin') then raise insufficient_privilege; end if;

  if p_expected_updated_at is null then
    insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
      values(p_gym_id,p_timezone,p_currency,p_opening_hours)
      on conflict(gym_id) do nothing returning updated_at into saved;
  else
    select timezone,currency,opening_hours into old_timezone,old_currency,old_hours
      from public.gym_settings where gym_id=p_gym_id and updated_at=p_expected_updated_at for update;
    if not found then return false; end if;
    update public.gym_settings
      set timezone=p_timezone,currency=p_currency,opening_hours=p_opening_hours,
        updated_at=greatest(pg_catalog.clock_timestamp(),updated_at+interval '1 microsecond')
      where gym_id=p_gym_id and updated_at=p_expected_updated_at returning updated_at into saved;
  end if;
  if not found then return false; end if;

  select name into old_name from public.gyms where id=p_gym_id and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  update public.gyms set name=p_name where id=p_gym_id and status='active';
  if not found then raise insufficient_privilege; end if;

  changes := pg_catalog.array_remove(array[
    case when p_name is distinct from old_name then 'display_name' end,
    case when p_timezone is distinct from old_timezone then 'timezone' end,
    case when p_currency is distinct from old_currency then 'currency' end,
    case when p_opening_hours is distinct from old_hours then 'opening_hours' end
  ],null);
  if pg_catalog.cardinality(changes)>0 then
    insert into studio_private.gym_settings_activity(gym_id,saved_at,actor_id,changed_fields)
      values(p_gym_id,saved,studio_private.request_user_id(),changes);
  end if;
  return true;
end $$;

create function studio_private.read_gym_settings_activity(p_gym uuid)
returns table(saved_at timestamptz,changed_fields text[]) language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  return query select a.saved_at,a.changed_fields from studio_private.gym_settings_activity a
    where a.gym_id=p_gym order by a.saved_at desc limit 8;
end $$;

revoke all on function studio_private.read_gym_settings_activity(uuid) from public,anon,authenticated,service_role;
grant execute on function studio_private.read_gym_settings_activity(uuid) to authenticated;

reset role;
revoke create on schema studio_private from studio_gym_settings_writer;
revoke studio_gym_settings_writer from current_user;

create function public.read_gym_settings_activity(p_gym uuid)
returns table(saved_at timestamptz,changed_fields text[]) language sql stable security invoker set search_path='' as $$
  select * from studio_private.read_gym_settings_activity($1)
$$;
revoke all on function public.read_gym_settings_activity(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_gym_settings_activity(uuid) to authenticated;
