begin;
set local search_path = extensions, public, pg_catalog;
select plan(16);

insert into auth.users(id,email,email_confirmed_at) values
  ('74110000-0000-4000-8000-000000000001','account-self@example.test',now()),
  ('74110000-0000-4000-8000-000000000002','account-other@example.test',now());
insert into public.profiles(id,full_name,phone) values
  ('74110000-0000-4000-8000-000000000002','Other profile','12345678');

create function pg_temp.account_profile_claims(anonymous boolean, method text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub','74110000-0000-4000-8000-000000000001',true);
  perform set_config('request.jwt.claims',jsonb_build_object(
    'sub','74110000-0000-4000-8000-000000000001','role','authenticated',
    'is_anonymous',anonymous,'amr',jsonb_build_array(jsonb_build_object('method',method)))::text,true);
end $$;

set local role authenticated;
do $$ begin perform pg_temp.account_profile_claims(false,'password'); end $$;
select is(auth.uid(),'74110000-0000-4000-8000-000000000001'::uuid,'Correct test account');
select lives_ok($$insert into public.profiles(full_name,phone) values('Own profile','+92 300 1234567')$$,'A permanent user can initialize their own profile');
select is((select id from public.profiles),'74110000-0000-4000-8000-000000000001'::uuid,'Only the authenticated profile is readable');
select lives_ok($$update public.profiles set full_name='Updated profile',phone=null$$,'Self-service profile fields can be updated');
select is((select full_name from public.profiles),'Updated profile','Read persisted profile');
select is((select count(id) from public.profiles where id='74110000-0000-4000-8000-000000000002'),0::bigint,'Other account remains invisible');
with changed as (update public.profiles set phone='5555' where id='74110000-0000-4000-8000-000000000002' returning id)
  select is((select count(*) from changed),0::bigint,'Cannot update another account');
select throws_ok($$insert into public.profiles(id,full_name) values('74110000-0000-4000-8000-000000000002','Forged')$$,'42501',null,'Cannot supply a profile identity');
select throws_ok($$update public.profiles set id='74110000-0000-4000-8000-000000000002'$$,'42501',null,'Cannot change profile identity');
select throws_ok($$update public.profiles set updated_at=now()$$,'42501',null,'Cannot change managed timestamps');
select throws_ok($$delete from public.profiles$$,'42501',null,'Cannot delete profiles');
do $$ begin perform pg_temp.account_profile_claims(true,'password'); end $$;
select is((select count(id) from public.profiles),0::bigint,'Anonymous Auth cannot read a profile');
do $$ begin perform pg_temp.account_profile_claims(false,'recovery'); end $$;
select is((select count(id) from public.profiles),0::bigint,'Recovery session cannot read its profile');
with changed as (update public.profiles set phone='5555' returning id)
  select is((select count(*) from changed),0::bigint,'Recovery session cannot update its profile');
reset role;
set local role anon;
select throws_ok($$select full_name from public.profiles$$,'42501',null,'Unauthenticated API cannot read profiles');
reset role;
select is((select phone from public.profiles where id='74110000-0000-4000-8000-000000000002'),'12345678','Other profile remains untouched');
select * from finish();
rollback;
