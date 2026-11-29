-- Validate tenant settings independently of the application and keep validators out of the Data API.
create function studio_private.is_gym_timezone(zone text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select zone ~ '^(UTC|[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)+)$'
    and zone !~ '^(posix|right)/'
    and exists (select from pg_catalog.pg_timezone_names where name = zone);
$function$;

create function studio_private.valid_gym_opening_hours(hours jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $function$
declare
  day jsonb;
  opens text;
  closes text;
begin
  if pg_catalog.jsonb_typeof(hours) is distinct from 'array' then
    return false;
  end if;
  if pg_catalog.jsonb_array_length(hours) <> 7 then
    return false;
  end if;
  for day in select value from pg_catalog.jsonb_array_elements(hours) loop
    if day = 'null'::jsonb then
      continue;
    end if;
    if pg_catalog.jsonb_typeof(day) <> 'array' then
      return false;
    end if;
    if pg_catalog.jsonb_array_length(day) <> 2
      or pg_catalog.jsonb_typeof(day->0) is distinct from 'string'
      or pg_catalog.jsonb_typeof(day->1) is distinct from 'string' then
      return false;
    end if;
    opens := day->>0;
    closes := day->>1;
    if opens !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or closes !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or opens collate pg_catalog."C" >= closes collate pg_catalog."C" then
      return false;
    end if;
  end loop;
  return true;
end;
$function$;

revoke all on function studio_private.is_gym_timezone(text), studio_private.valid_gym_opening_hours(jsonb)
  from public, anon, authenticated, service_role;

create table public.gym_settings (
  gym_id uuid primary key references public.gyms (id) on update restrict on delete restrict,
  timezone text not null constraint gym_settings_valid_timezone check (studio_private.is_gym_timezone(timezone)),
  -- ISO 4217 List One, SIX, 2026-09-17. Currency codes with defined minor units, excluding fund codes.
  currency text not null constraint gym_settings_valid_currency check (currency in (
    'AED', 'AFN', 'ALL', 'AMD', 'AOA', 'ARS', 'AUD', 'AWG', 'AZN', 'BAM', 'BBD', 'BDT', 'BHD', 'BIF', 'BMD', 'BND', 'BOB', 'BRL', 'BSD', 'BTN', 'BWP', 'BYN', 'BZD',
    'CAD', 'CDF', 'CHF', 'CLP', 'CNY', 'COP', 'CRC', 'CUP', 'CVE', 'CZK', 'DJF', 'DKK', 'DOP', 'DZD', 'EGP', 'ERN', 'ETB', 'EUR', 'FJD', 'FKP', 'GBP', 'GEL', 'GHS', 'GIP',
    'GMD', 'GNF', 'GTQ', 'GYD', 'HKD', 'HNL', 'HTG', 'HUF', 'IDR', 'ILS', 'INR', 'IQD', 'IRR', 'ISK', 'JMD', 'JOD', 'JPY', 'KES', 'KGS', 'KHR', 'KMF', 'KPW', 'KRW', 'KWD',
    'KYD', 'KZT', 'LAK', 'LBP', 'LKR', 'LRD', 'LSL', 'LYD', 'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT', 'MOP', 'MRU', 'MUR', 'MVR', 'MWK', 'MXN', 'MYR', 'MZN', 'NAD',
    'NGN', 'NIO', 'NOK', 'NPR', 'NZD', 'OMR', 'PAB', 'PEN', 'PGK', 'PHP', 'PKR', 'PLN', 'PYG', 'QAR', 'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD', 'SCR', 'SDG', 'SEK', 'SGD',
    'SHP', 'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SVC', 'SYP', 'SZL', 'THB', 'TJS', 'TMT', 'TND', 'TOP', 'TRY', 'TTD', 'TWD', 'TZS', 'UAH', 'UGX', 'USD', 'UYU', 'UZS', 'VED',
    'VES', 'VND', 'VUV', 'WST', 'XAF', 'XCD', 'XCG', 'XOF', 'XPF', 'YER', 'ZAR', 'ZMW', 'ZWG'
  )),
  -- Monday through Sunday. Each entry is null (closed) or a same-day [opens, closes] pair.
  opening_hours jsonb not null constraint gym_settings_valid_opening_hours
    check (studio_private.valid_gym_opening_hours(opening_hours)),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

alter table public.gym_settings enable row level security;
revoke all on table public.gym_settings from public, anon, authenticated, service_role;
grant select (gym_id, timezone, currency, opening_hours, updated_at) on table public.gym_settings to authenticated;

-- Only the private function's owner can make ordinary settings writes.
create role studio_gym_settings_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_gym_settings_writer to current_user with inherit false, set true;
grant usage on schema public, studio_private to studio_gym_settings_writer;
grant select (id, status), update (name) on table public.gyms to studio_gym_settings_writer;
grant select (gym_id, updated_at), insert (gym_id, timezone, currency, opening_hours),
  update (timezone, currency, opening_hours, updated_at) on table public.gym_settings to studio_gym_settings_writer;
grant execute on function studio_private.is_gym_timezone(text), studio_private.valid_gym_opening_hours(jsonb)
  to studio_gym_settings_writer;

-- Temporarily inherit the helper owner's grant option. The resulting EXECUTE
-- grant comes from that owner and survives removal of the migrator's membership.
grant studio_tenant_policy_reader to current_user with inherit true, set false;
grant execute on function studio_private.has_active_gym_access(uuid, text) to studio_gym_settings_writer;
revoke studio_tenant_policy_reader from current_user;

create policy gym_settings_admin_select on public.gym_settings
  for select to authenticated, studio_gym_settings_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy gym_settings_admin_insert on public.gym_settings
  for insert to studio_gym_settings_writer
  with check (studio_private.has_active_gym_access(gym_id, 'gym_admin'));
create policy gym_settings_admin_update on public.gym_settings
  for update to studio_gym_settings_writer
  using (studio_private.has_active_gym_access(gym_id, 'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id, 'gym_admin'));

create policy gyms_settings_writer_select on public.gyms
  for select to studio_gym_settings_writer using (studio_private.has_active_gym_access(id, 'gym_admin'));
create policy gyms_admin_update_name on public.gyms
  for update to studio_gym_settings_writer
  using (studio_private.has_active_gym_access(id, 'gym_admin'))
  with check (
    studio_private.has_active_gym_access(id, 'gym_admin')
    and pg_catalog.btrim(name) = name and name !~ '[[:cntrl:]]'
  );

-- A first save lazily creates settings. On later saves the page's timestamp prevents lost edits.
-- The restricted owner is subject to RLS. Failure to update the gym rolls the settings write back.
create function studio_private.save_gym_settings(
  p_gym_id uuid,
  p_name text,
  p_timezone text,
  p_currency text,
  p_opening_hours jsonb,
  p_expected_updated_at timestamptz
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
begin
  if not studio_private.has_active_gym_access(p_gym_id, 'gym_admin') then
    raise exception 'Gym settings access denied' using errcode = '42501';
  end if;

  if p_expected_updated_at is null then
    insert into public.gym_settings (gym_id, timezone, currency, opening_hours)
      values (p_gym_id, p_timezone, p_currency, p_opening_hours)
      on conflict (gym_id) do nothing;
  else
    update public.gym_settings
      set timezone = p_timezone, currency = p_currency, opening_hours = p_opening_hours,
        updated_at = greatest(pg_catalog.clock_timestamp(), updated_at + interval '1 microsecond')
      where gym_id = p_gym_id and updated_at = p_expected_updated_at;
  end if;
  if not found then
    return false;
  end if;

  update public.gyms set name = p_name where id = p_gym_id and status = 'active';
  if not found then
    raise exception 'Gym settings access denied' using errcode = '42501';
  end if;
  return true;
end;
$function$;

revoke all on function studio_private.save_gym_settings(uuid, text, text, text, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function studio_private.save_gym_settings(uuid, text, text, text, jsonb, timestamptz) to authenticated;
grant create on schema studio_private to studio_gym_settings_writer;
alter function studio_private.save_gym_settings(uuid, text, text, text, jsonb, timestamptz)
  owner to studio_gym_settings_writer;
revoke create on schema studio_private from studio_gym_settings_writer;
revoke studio_gym_settings_writer from current_user;

-- Fail closed if the executor could not establish the writer's effective privileges.
do $verify_settings_writer$
begin
  if not pg_catalog.has_schema_privilege('studio_gym_settings_writer', 'public', 'USAGE')
    or not pg_catalog.has_schema_privilege('studio_gym_settings_writer', 'studio_private', 'USAGE')
    or pg_catalog.has_schema_privilege('studio_gym_settings_writer', 'public', 'CREATE')
    or pg_catalog.has_schema_privilege('studio_gym_settings_writer', 'studio_private', 'CREATE')
    or not pg_catalog.has_function_privilege(
      'studio_gym_settings_writer', 'studio_private.has_active_gym_access(uuid,text)', 'EXECUTE'
    ) then
    raise exception 'Gym settings writer has unexpected schema or function permissions' using errcode = '42501';
  end if;
end;
$verify_settings_writer$;

-- This is the only new public RPC. Keep the definer in the non-exposed schema.
create function public.save_gym_settings(
  p_gym_id uuid,
  p_name text,
  p_timezone text,
  p_currency text,
  p_opening_hours jsonb,
  p_expected_updated_at timestamptz
)
returns boolean
language sql
volatile
security invoker
set search_path = ''
as $function$
  select studio_private.save_gym_settings($1, $2, $3, $4, $5, $6);
$function$;

revoke all on function public.save_gym_settings(uuid, text, text, text, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.save_gym_settings(uuid, text, text, text, jsonb, timestamptz) to authenticated;
