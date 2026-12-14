create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role studio_migrator login createrole bypassrls;
grant authenticated,anon,service_role to studio_migrator with inherit false,set true;
grant create on database studio_recurring_ci to studio_migrator;
alter schema public owner to studio_migrator;
create schema auth;
create table auth.users(id uuid primary key,email text,is_anonymous boolean not null default false,
  email_confirmed_at timestamptz,phone text,phone_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text,created_at timestamptz,updated_at timestamptz);
create function auth.uid() returns uuid language sql stable set search_path='' as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to studio_migrator,anon,authenticated,service_role;
grant references(id),select on auth.users to studio_migrator;
grant select on auth.mfa_factors to studio_migrator;
alter default privileges for role studio_migrator in schema public grant all on tables to anon,authenticated,service_role;
set session authorization studio_migrator;
create publication supabase_realtime;
reset session authorization;
