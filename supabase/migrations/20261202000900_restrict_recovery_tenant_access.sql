-- Password recovery sessions can reset the account password through Auth.
-- The tenant Data API must apply the same purpose restriction as the app.
-- CREATE OR REPLACE preserves the existing owner and EXECUTE grants.
create or replace function studio_private.request_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select case when claim.jwt->>'is_anonymous' is distinct from 'true'
    and (claim.jwt->'amr' is null or pg_catalog.jsonb_typeof(claim.jwt->'amr') = 'array')
    and not coalesce(claim.jwt->'amr' @> '[{"method":"recovery"}]'::jsonb, false)
    and not coalesce(claim.jwt->'amr' @> '["recovery"]'::jsonb, false)
    then auth.uid() end
  from (select nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb as jwt) as claim;
$function$;
