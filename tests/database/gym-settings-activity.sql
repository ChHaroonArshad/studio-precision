-- Run only on an isolated PostgreSQL database with all migrations applied.
begin;

insert into auth.users(id,email) values
 ('67100000-0000-4000-8000-000000000001','settings-audit-admin@example.test'),
 ('67100000-0000-4000-8000-000000000002','settings-audit-trainer@example.test');
insert into public.gyms(id,name,slug,status) values
 ('67100000-0000-4000-8000-000000000011','Audit Gym','settings-audit-a','active'),
 ('67100000-0000-4000-8000-000000000012','Other Gym','settings-audit-b','active');
insert into public.gym_members(gym_id,user_id,role,status) values
 ('67100000-0000-4000-8000-000000000011','67100000-0000-4000-8000-000000000001','gym_admin','active'),
 ('67100000-0000-4000-8000-000000000011','67100000-0000-4000-8000-000000000002','trainer','active');

set local role authenticated;
select set_config('request.jwt.claim.sub','67100000-0000-4000-8000-000000000001',true),
  set_config('request.jwt.claims','{"sub":"67100000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}',true);

do $cases$
declare
  gym constant uuid := '67100000-0000-4000-8000-000000000011';
  hours constant jsonb := '[null,null,null,null,null,null,null]';
  first_edit timestamptz;
  active_edit timestamptz;
begin
  if exists(select from public.read_gym_settings_activity(gym)) then raise exception 'New gym should have no audit rows'; end if;
  if not public.save_gym_settings(gym,'Audit Gym','UTC','USD',hours,null) then raise exception 'Initial save failed'; end if;
  if (select changed_fields from public.read_gym_settings_activity(gym)) is distinct from
    array['timezone','currency','opening_hours']::text[] then raise exception 'Initial changed categories are incorrect'; end if;
  select updated_at into first_edit from public.gym_settings where gym_id=gym;
  if not public.save_gym_settings(gym,'Updated Audit Gym','UTC','USD',hours,first_edit) then raise exception 'Rename failed'; end if;
  if (select changed_fields from public.read_gym_settings_activity(gym) limit 1) is distinct from
    array['display_name']::text[] then raise exception 'Rename audit should contain only the display name category'; end if;
  if public.save_gym_settings(gym,'Stale rename','UTC','USD',hours,first_edit) then raise exception 'Stale save succeeded'; end if;
  select updated_at into active_edit from public.gym_settings where gym_id=gym;
  if not public.save_gym_settings(gym,'Updated Audit Gym','UTC','USD',hours,active_edit) then raise exception 'Identical save failed'; end if;
  if (select count(*) from public.read_gym_settings_activity(gym)) <> 2 then raise exception 'Unexpected audit rows for stale or unchanged saves'; end if;
  if (select name from public.gyms where id=gym) <> 'Updated Audit Gym' then raise exception 'Stale save changed the name'; end if;

  select updated_at into active_edit from public.gym_settings where gym_id=gym;
  begin
    perform public.save_gym_settings(gym,'Invalid hours','UTC','USD','[]',active_edit);
    raise exception 'Invalid hours saved';
  exception when check_violation then null;
  end;
  if (select count(*) from public.read_gym_settings_activity(gym)) <> 2 or
    (select updated_at from public.gym_settings where gym_id=gym) is distinct from active_edit then raise exception 'Invalid settings changed saved state'; end if;
  begin
    perform public.read_gym_settings_activity('67100000-0000-4000-8000-000000000012');
    raise exception 'Cross-tenant settings audit read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform actor_id from studio_private.gym_settings_activity;
    raise exception 'Direct audit read exposed actor identity';
  exception when insufficient_privilege then null;
  end;
end
$cases$;

select set_config('request.jwt.claim.sub','67100000-0000-4000-8000-000000000002',true),
  set_config('request.jwt.claims','{"sub":"67100000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}',true);
do $trainer$
begin
  perform public.read_gym_settings_activity('67100000-0000-4000-8000-000000000011');
  raise exception 'Trainer read the settings audit';
exception when insufficient_privilege then null;
end
$trainer$;

reset role;
do $private$
begin
  if (select count(*) from studio_private.gym_settings_activity
      where actor_id='67100000-0000-4000-8000-000000000001') <> 2 then
    raise exception 'Audit rows must record the verified actor';
  end if;
  if has_function_privilege('anon','public.read_gym_settings_activity(uuid)','EXECUTE')
    or has_function_privilege('service_role','public.read_gym_settings_activity(uuid)','EXECUTE') then
    raise exception 'Unexpected audit RPC execution grant';
  end if;
  if has_schema_privilege('studio_gym_settings_writer','studio_private','CREATE') then
    raise exception 'Temporary schema privilege remained granted';
  end if;
end
$private$;

insert into public.membership_plans(gym_id,name,duration_months,price_minor,currency,currency_minor_digits,status)
  values('67100000-0000-4000-8000-000000000011','Settings audit fixture plan',1,1000,'USD',2,'active');
set local role authenticated;
select set_config('request.jwt.claim.sub','67100000-0000-4000-8000-000000000001',true),
  set_config('request.jwt.claims','{"sub":"67100000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}',true);
do $currency$
declare
  gym constant uuid := '67100000-0000-4000-8000-000000000011';
  token timestamptz;
begin
  select updated_at into token from public.gym_settings where gym_id=gym;
  begin
    perform public.save_gym_settings(gym,'Rejected currency edit','UTC','GBP','[null,null,null,null,null,null,null]',token);
    raise exception 'Currency lock was bypassed';
  exception when foreign_key_violation then null;
  end;
  if (select count(*) from public.read_gym_settings_activity(gym)) <> 2
    or (select name from public.gyms where id=gym) <> 'Updated Audit Gym'
    or (select updated_at from public.gym_settings where gym_id=gym) is distinct from token then
    raise exception 'Rejected currency save changed the settings or audit';
  end if;
end
$currency$;

reset role;
update public.gym_members set status='revoked'
  where gym_id='67100000-0000-4000-8000-000000000011' and user_id='67100000-0000-4000-8000-000000000001';
set local role authenticated;
do $revoked$
begin
  perform public.read_gym_settings_activity('67100000-0000-4000-8000-000000000011');
  raise exception 'Revoked Gym Admin read the audit';
exception when insufficient_privilege then null;
end
$revoked$;

rollback;
