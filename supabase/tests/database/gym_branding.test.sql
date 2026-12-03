begin;
set local search_path to public,extensions;
select no_plan();

create function pg_temp.brand_id(n int) returns uuid language sql immutable as $$
  select ('b9a22f00-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.brand_actor(n int,anonymous boolean default false,recovery boolean default false) returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.brand_id(n)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.brand_id(n),'role','authenticated','is_anonymous',anonymous,
     'amr',case when recovery then '[{"method":"recovery"}]'::jsonb else '[{"method":"password"}]'::jsonb end)::text,true);
  return auth.uid();
end $$;
create function pg_temp.brand_save(gym int,revision int,fields jsonb,clear boolean default false) returns integer language sql as $$
  select public.save_gym_branding(pg_temp.brand_id(gym),revision,clear,fields)
$$;

insert into auth.users(id,email,email_confirmed_at,is_anonymous)
select pg_temp.brand_id(n),'brand-'||n||'@example.test',now(),n=8 from generate_series(1,8)n;
insert into public.gyms(id,slug,name,status) values
 (pg_temp.brand_id(10),'branding-red','Original Gym Red','active'),
 (pg_temp.brand_id(20),'branding-green','Original Gym Green','active'),
 (pg_temp.brand_id(30),'branding-suspended','Suspended Gym','suspended');
insert into public.gym_members(gym_id,user_id,role,status)
select pg_temp.brand_id(gym),pg_temp.brand_id(actor),role,status from (values
 (10,1,'gym_admin','active'),(20,2,'gym_admin','active'),(10,3,'member','active'),
 (20,4,'member','active'),(10,5,'trainer','active'),(10,6,'gym_admin','revoked'),
 (30,7,'gym_admin','active'),(10,8,'gym_admin','active')) memberships(gym,actor,role,status);

select ok(not has_schema_privilege('authenticated','studio_private','CREATE'),'API role cannot create in the private schema');
select ok(not has_table_privilege('authenticated','public.gym_branding','SELECT,UPDATE,INSERT,DELETE'),'only column-level reads are granted');
select ok(not has_any_column_privilege('authenticated','public.gym_branding','INSERT,UPDATE'),'authenticated has no direct writes');
select ok(not has_any_column_privilege('service_role','public.gym_branding','SELECT,INSERT,UPDATE'),'service role has no brand grants');
select ok(not has_any_column_privilege('authenticated','studio_private.gym_branding_activity','SELECT,INSERT,UPDATE'),'audit data is private');
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.gym_branding'::regclass,'studio_private.gym_branding_activity'::regclass)),'both tables enable RLS');
select ok((select not (rolcanlogin or rolbypassrls or rolcreaterole or rolsuper) from pg_roles where rolname='studio_gym_branding_writer'),'writer is narrowly scoped');
select ok(not has_schema_privilege('studio_gym_branding_writer','studio_private','CREATE'),'writer cannot create schema objects');
select ok(not has_column_privilege('studio_gym_branding_writer','public.gyms','name','UPDATE'),'operational gym name is outside writer grants');
select ok(not has_function_privilege('anon','public.save_gym_branding(uuid,integer,boolean,jsonb)','EXECUTE'),'anon cannot invoke wrapper');

set local role authenticated;
select is(pg_temp.brand_actor(1),pg_temp.brand_id(1),'Gym Admin identity matches JWT');
select is(pg_temp.brand_save(10,0,'{"display_name":"Crimson Studio","tagline":"Train with purpose","logo":"summit","primary_color":"#702A49","accent_color":"#75582E","contact_email":"hello@example.test","contact_phone":"+442079460123"}'),1,'authorized creation');
select is((select display_name from public.gym_branding),'Crimson Studio','only authorized branding visible');
select is(pg_temp.brand_save(10,0,'{"display_name":"Old edit"}'),null::int,'stale editor rejected');
select throws_ok($$select pg_temp.brand_save(20,0,'{}')$$,'42501',null,'cross-gym writes rejected');
select throws_ok($$update public.gym_branding set revision=42$$,'42501',null,'direct protected column update rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"gym_id":"bad"}')$$,'22023',null,'unknown identity field rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"logo":"https://example.test/unsafe.svg"}')$$,'23514',null,'unapproved remote logo rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"primary_color":"url(javascript:alert(1))"}')$$,'23514',null,'CSS injection rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"accent_color":"#FFFFFF"}')$$,'23514',null,'low contrast palette rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"tagline":"<script>alert(1)</script>"}')$$,'23514',null,'HTML tags rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"contact_email":"contact@example.test?x=1"}')$$,'23514',null,'contact URL parameters rejected');
select throws_ok($$select pg_temp.brand_save(10,1,'{"contact_phone":"javascript:alert(1)"}')$$,'23514',null,'untrusted contact protocol rejected');
select is((select revision from public.gym_branding),1,'invalid requests add no version');
select is(pg_temp.brand_actor(2),pg_temp.brand_id(2),'other Gym Admin identity matches JWT');
select is(pg_temp.brand_save(20,0,'{"display_name":"Verdant Studio","logo":"orbit","primary_color":"#234737"}'),1,'second tenant independently saves branding');
select results_eq($$select display_name from public.gym_branding$$,$$values('Verdant Studio'::text)$$,'second tenant sees only own brand');
select is(pg_temp.brand_actor(3),pg_temp.brand_id(3),'Member identity matches JWT');
select results_eq($$select display_name from public.gym_branding$$,$$values('Crimson Studio'::text)$$,'Member sees own gym brand');
select throws_ok($$select pg_temp.brand_save(10,1,'{}',true)$$,'42501',null,'Member cannot reset brand');
select is(pg_temp.brand_actor(4),pg_temp.brand_id(4),'other Member identity matches JWT');
select results_eq($$select display_name from public.gym_branding$$,$$values('Verdant Studio'::text)$$,'other Member sees own gym brand');
select is(pg_temp.brand_actor(5),pg_temp.brand_id(5),'Trainer identity matches JWT');
select is((select display_name from public.gym_branding),'Crimson Studio','Trainer sees own gym brand');
select throws_ok($$select pg_temp.brand_save(10,1,'{}')$$,'42501',null,'Trainer cannot write');
select is(pg_temp.brand_actor(6),pg_temp.brand_id(6),'revoked identity matches JWT');
select is((select count(*) from public.gym_branding),0::bigint,'revoked user denied');
select throws_ok($$select pg_temp.brand_save(10,1,'{}')$$,'42501',null,'revoked admin cannot write');
select is(pg_temp.brand_actor(7),pg_temp.brand_id(7),'suspended gym identity matches JWT');
select throws_ok($$select pg_temp.brand_save(30,0,'{}')$$,'42501',null,'suspension prevents saves');
select is(pg_temp.brand_actor(8,true),pg_temp.brand_id(8),'anonymous Auth identity matches JWT');
select is((select count(*) from public.gym_branding),0::bigint,'anonymous Auth sees no branding');
select throws_ok($$select pg_temp.brand_save(10,1,'{}')$$,'42501',null,'anonymous Auth cannot write even with a role');
select is(pg_temp.brand_actor(1,false,true),pg_temp.brand_id(1),'recovery identity matches JWT');
select is((select count(*) from public.gym_branding),0::bigint,'recovery sees no branding');
select throws_ok($$select pg_temp.brand_save(10,1,'{}')$$,'42501',null,'recovery cannot write');
select is(pg_temp.brand_actor(1),pg_temp.brand_id(1),'normal authenticated identity restored');
select is(pg_temp.brand_save(10,1,'{}',true),2,'reset creates a new revision');
select is((select display_name from public.gym_branding),null::text,'reset restores inherited operational name');

reset role;
select results_eq($$select action from studio_private.gym_branding_activity where gym_id=pg_temp.brand_id(10) order by revision$$,
  $$values ('save'::text),('reset')$$,'audit preserves reset history and excludes rejected requests');
select is((select name from public.gyms where id=pg_temp.brand_id(10)),'Original Gym Red','operational identity unchanged');
update public.gyms set status='suspended' where id=pg_temp.brand_id(20);
set local role authenticated;
select is(pg_temp.brand_actor(4),pg_temp.brand_id(4),'suspended member identity matches JWT');
select is((select count(*) from public.gym_branding),0::bigint,'existing branding becomes inaccessible when suspended');
set local role anon;
select throws_ok($$select display_name from public.gym_branding$$,'42501',null,'signed-out reads denied');
select throws_ok($$select pg_temp.brand_save(10,2,'{}')$$,'42501',null,'signed-out writes denied');

select * from finish();
rollback;
