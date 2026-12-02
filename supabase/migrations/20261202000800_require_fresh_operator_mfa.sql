-- Supabase AMR timestamps use whole seconds. Require the next whole second so
-- MFA completed before a grant transition cannot pass within the same second.
alter table studio_private.platform_operators
  add column totp_verified_after bigint not null
  default (floor(extract(epoch from clock_timestamp()))::bigint + 1);

grant select (totp_verified_after) on studio_private.platform_operators
  to studio_platform_reader, studio_platform_writer;

create function studio_private.set_operator_recovery_mfa_cutoff()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.totp_verified_after := greatest(
    old.totp_verified_after + 1, floor(extract(epoch from clock_timestamp()))::bigint + 1
  );
  return new;
end
$$;

revoke all on function studio_private.set_operator_recovery_mfa_cutoff()
  from public, anon, authenticated, service_role;

create trigger platform_operator_recovery_mfa_cutoff
  before update of revoked_at on studio_private.platform_operators
  for each row when (old.revoked_at is not null and new.revoked_at is null)
  execute function studio_private.set_operator_recovery_mfa_cutoff();

create or replace function studio_private.platform_actor(p_permission text) returns uuid
language sql stable security invoker set search_path = '' as $$
  select p.user_id
  from studio_private.platform_operators p
  cross join (select nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb as jwt) as claim
  where p.user_id = (select id from studio_private.platform_identity())
    and p.revoked_at is null and p.permissions @> array[p_permission]
    and claim.jwt->>'aal' = 'aal2'
    and (select studio_private.platform_verified_totp())
    and exists (
      select from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(claim.jwt->'amr') = 'array' then claim.jwt->'amr' else '[]'::jsonb end
      ) as method(entry)
      where method.entry->>'method' = 'totp'
        and case when pg_catalog.jsonb_typeof(method.entry->'timestamp') = 'number'
          then (method.entry->>'timestamp')::numeric >= p.totp_verified_after
          else false end
    )
$$;
