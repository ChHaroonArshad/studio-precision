begin;
set local search_path = public, extensions;
select no_plan();

create function pg_temp.platform_id(n integer) returns uuid language sql immutable as $$
  select ('35120000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.platform_session(n integer, assurance text default 'aal2', anonymous boolean default false,
  recovery boolean default false, verified_at bigint default floor(extract(epoch from clock_timestamp()))::bigint + 3)
returns uuid language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', pg_temp.platform_id(n)::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub',pg_temp.platform_id(n),'role','authenticated','aal',assurance,'is_anonymous',anonymous,
    'email','invitee@example.test','user_metadata',jsonb_build_object('platform_admin',true,'aal','aal2'),
    'iat',floor(extract(epoch from clock_timestamp()))+3,
    'amr',case when recovery then '[{"method":"recovery"}]'::jsonb
      when assurance = 'aal2' then jsonb_build_array(jsonb_build_object('method','totp','timestamp',verified_at))
      else '[]'::jsonb end
  )::text, true);
  return auth.uid();
end
$$;
create function pg_temp.prepare_platform_gym(n int,slug text,email text default 'invitee@example.test')
returns text language sql as $$
  select public.platform_provision(pg_temp.platform_id(n),'Named studio',slug,'Pacific/Kiritimati','USD',email,'active')
$$;
create temporary table platform_fixture(gym uuid, invitation uuid, revision timestamptz) on commit drop;
grant select on platform_fixture to authenticated;

insert into auth.users(id,email,email_confirmed_at,is_anonymous) values
  (pg_temp.platform_id(1),'operator@example.test',now(),false),
  (pg_temp.platform_id(2),'invitee@example.test',now(),false),
  (pg_temp.platform_id(3),'tenant@example.test',now(),false),
  (pg_temp.platform_id(4),'unconfirmed@example.test',null,false),
  (pg_temp.platform_id(5),'audit@example.test',now(),false),
  (pg_temp.platform_id(6),'unverified-factor@example.test',now(),false);
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at) values
  (pg_temp.platform_id(101),pg_temp.platform_id(1),'totp','verified',now(),now()),
  (pg_temp.platform_id(105),pg_temp.platform_id(5),'totp','verified',now(),now()),
  (pg_temp.platform_id(106),pg_temp.platform_id(6),'totp','unverified',now(),now());
insert into public.gyms(id,name,slug,status) values (pg_temp.platform_id(21),'Other tenant','other-tenant','active');
insert into public.gym_members(gym_id,user_id,role,status) values (pg_temp.platform_id(21),pg_temp.platform_id(3),'gym_admin','active');
select lives_ok($$select studio_private.platform_operator_maintenance(pg_temp.platform_id(1),'bootstrap',
  array['overview','provision','gym_status','audit'],'OPS-1201')$$,'trusted bootstrap is audited');
select lives_ok($$select studio_private.platform_operator_maintenance(pg_temp.platform_id(5),'bootstrap',
  array['overview','audit'],'OPS-1202')$$,'read-only operator can be granted distinct capabilities');
select throws_ok($$select studio_private.platform_operator_maintenance(pg_temp.platform_id(6),'bootstrap',
  array['overview'],'OPS-1203')$$,'22023',null,'unverified factor cannot bootstrap');
select ok(not has_table_privilege('authenticated','studio_private.platform_audit','SELECT')
  and not has_table_privilege('service_role','studio_private.platform_operators','INSERT')
  and not has_table_privilege('studio_platform_reader','public.gym_members','SELECT')
  and not has_any_column_privilege('studio_platform_writer','public.members','SELECT')
  and not has_any_column_privilege('studio_platform_writer','studio_private.platform_operators','UPDATE')
  and not has_any_column_privilege('studio_platform_writer','studio_private.platform_audit','UPDATE')
  and not has_table_privilege('studio_platform_writer','studio_private.platform_audit','DELETE'),
  'narrow runtime roles cannot read customers, change staff, or rewrite audit');

set local role anon;
select throws_ok($$select public.platform_access()$$,'42501',null,'unauthenticated Data API cannot call platform functions');
select throws_ok($$select public.platform_gym_detail(pg_temp.platform_id(21))$$,'42501',null,'anonymous request cannot read platform gym detail');
set local role authenticated;
select is(pg_temp.platform_session(3),pg_temp.platform_id(3),'tenant Admin signed subject fixture');
select is(public.platform_access()->>'kind','denied','tenant Admin cannot promote themselves via metadata');
select throws_ok($$select public.platform_dashboard('',1)$$,'42501',null,'tenant Admin cannot read platform metrics');
select throws_ok($$select public.platform_gym_detail(pg_temp.platform_id(21))$$,'42501',null,'tenant Admin cannot see their own gym via platform privileges');
select throws_ok($$insert into studio_private.platform_operators values(pg_temp.platform_id(3),array['overview'],null)$$,'42501',null,'direct grant denied');
select throws_ok($$select studio_private.platform_operator_maintenance(pg_temp.platform_id(3),'bootstrap',array['overview'],'OPS-1204')$$,
  '42501',null,'trusted runbook cannot be invoked by tenant');
select is(pg_temp.platform_session(1,'aal1'),pg_temp.platform_id(1),'operator signed subject fixture');
select is(public.platform_access()->>'kind','step_up','aal1 shows step-up without exposing capabilities');
select throws_ok($$select public.platform_gym_detail(pg_temp.platform_id(21))$$,'42501',null,'gym detail requires fresh MFA');
select throws_ok($$select pg_temp.prepare_platform_gym(11,'named-studio')$$,'42501',null,'MFA enforced at the database boundary');
select is(pg_temp.platform_session(1,'aal2',true),pg_temp.platform_id(1),'anonymous Auth has a subject');
select is(public.platform_access()->>'kind','denied','permanent identity policy denies anonymous Auth');
select is(pg_temp.platform_session(1,'aal2',false,true),pg_temp.platform_id(1),'recovery token has a subject');
select is(public.platform_access()->>'kind','denied','recovery token cannot perform platform operations');
select is(pg_temp.platform_session(1,'aal2',false,false,1),pg_temp.platform_id(1),'pre-grant MFA has the operator subject');
select is(public.platform_access()->>'kind','step_up','MFA completed before bootstrap cannot open the platform');
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'verified staff subject');
select is(public.platform_access()->>'kind','ready','verified operator has platform access');
select is(public.platform_gym_detail(pg_temp.platform_id(21))->>'name','Other tenant','authorized platform operator can read gym metadata');
select is(public.platform_gym_detail(pg_temp.platform_id(22)),null::jsonb,'unknown gym has no platform detail');
select is(public.platform_provision(pg_temp.platform_id(99),'Broken','broken','UTC','ZZZ','invitee@example.test','active'),
  'invalid','invalid tenant setting rolls back the whole transaction');
select is(pg_temp.prepare_platform_gym(11,'named-studio'),'created','gym, settings, invitation and events prepared');
select is(pg_temp.prepare_platform_gym(11,'named-studio'),'unchanged','retry uses the same request and payload');
select is(pg_temp.prepare_platform_gym(11,'changed-studio'),'conflict','same request with changed payload denied');
select is(pg_temp.prepare_platform_gym(12,'named-studio'),'conflict','different request cannot duplicate the slug');
select is((public.platform_dashboard('',1)->'stats'->>'total')::int,2,'failed and duplicate provision creates no orphan gym');
select is((public.platform_dashboard('',1)->'stats'->>'pending')::int,1,'one pending invitation');
select is(public.platform_dashboard('named',1)->'gyms'->0->>'onboarding','awaiting_admin','staged gym discovered in authorized directory');
select throws_ok($$select public.platform_dashboard('',102)$$,'22023',null,'invalid directory pagination rejected');

reset role;
insert into platform_fixture select g.id,i.id,g.updated_at from public.gyms g join studio_private.platform_invitations i on i.gym_id=g.id
  where g.slug='named-studio';
set local role authenticated;
select is(public.platform_gym_status((select gym from platform_fixture),(select revision from platform_fixture),'active','access_restored'),
  'conflict','cannot restore a gym before the invitation is accepted');
select is(pg_temp.platform_session(3),pg_temp.platform_id(3),'another gym Admin is a distinct identity');
select is(public.platform_accept((select invitation from platform_fixture),'Intruder'),'unavailable','JWT email or tenant role cannot replace confirmed Auth email');
select is(pg_temp.platform_session(2),pg_temp.platform_id(2),'recipient subject matches confirmed account');
select is(public.platform_accept((select invitation from platform_fixture),'First Admin'),'accepted','acceptance creates first Gym Admin atomically');
select is(public.platform_accept((select invitation from platform_fixture),'Different Name'),'already_accepted','accepted invite retry preserves original role and name');
select ok(studio_private.has_active_gym_access((select gym from platform_fixture),'gym_admin'),'first Admin portal becomes available');
select ok(not studio_private.has_active_gym_access(pg_temp.platform_id(21),'gym_admin'),'new Admin has no access to another tenant');
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'platform operator returns');
select is(public.platform_gym_detail((select gym from platform_fixture))->>'initial_admin_email','invitee@example.test',
  'provision permission sees the accepted invitation email');
do $$ begin perform pg_temp.platform_session(5); end $$;
select is(public.platform_gym_detail((select gym from platform_fixture))->>'initial_admin_email',null::text,
  'audit-only operator does not see accepted invitation contact');
select ok(jsonb_array_length(public.platform_gym_detail((select gym from platform_fixture))->'activity') > 0,
  'audit permission sees gym-scoped activity');
do $$ begin perform pg_temp.platform_session(1); end $$;
select ok(not studio_private.has_active_gym_access((select gym from platform_fixture),'gym_admin'),'platform permission gives no customer portal access');
select is(public.platform_gym_status((select gym from platform_fixture),(select revision - interval '1 day' from platform_fixture),'suspended','policy_review'),
  'conflict','old gym revision cannot suspend');
select is(public.platform_gym_status((select gym from platform_fixture),
  (public.platform_dashboard('named',1)->'gyms'->0->>'updated_at')::timestamptz,'suspended','policy_review'),'updated','authorized suspension commits');
select is(pg_temp.platform_session(2),pg_temp.platform_id(2),'same tenant token after suspension');
select ok(not studio_private.has_active_gym_access((select gym from platform_fixture),'gym_admin'),'suspension denied without destroying membership');
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'authorized operator restores');
select is(public.platform_gym_status((select gym from platform_fixture),
  (public.platform_dashboard('named',1)->'gyms'->0->>'updated_at')::timestamptz,'active','access_restored'),'updated','restoration commits');
select throws_ok($$update studio_private.platform_audit set occurred_at=now()$$,'42501',null,'audit cannot be updated over API');
select is(pg_temp.platform_session(5),pg_temp.platform_id(5),'scope-limited audit operator');
select ok((public.platform_dashboard('',1)->'gyms'->0->'invitation')='null'::jsonb,'audit operator cannot see invitation addresses');
select throws_ok($$select pg_temp.prepare_platform_gym(13,'audit-denied')$$,'42501',null,'audit-only capability cannot provision');

reset role;
select set_config('studio_test.previous_operator_totp',
  (select totp_verified_after::text from studio_private.platform_operators where user_id=pg_temp.platform_id(1)),true);
select lives_ok($$select studio_private.platform_operator_maintenance(pg_temp.platform_id(1),'revoke',null,'OPS-1205')$$,'trusted revocation recorded');
set local role authenticated;
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'same signed role fixture after revocation');
select is(public.platform_access()->>'kind','denied','signed aal2 no longer permits privileged operations');
reset role;

select lives_ok($$select studio_private.platform_operator_maintenance(pg_temp.platform_id(1),'recover',
  array['overview','provision','gym_status','audit'],'OPS-1206')$$,'trusted operator recovery is audited');
set local role authenticated;
select is(pg_temp.platform_session(1,'aal2',false,false,current_setting('studio_test.previous_operator_totp')::bigint),
  pg_temp.platform_id(1),'restored identity still matches the previous MFA session');
select is(public.platform_access()->>'kind','step_up','fresh token issuance cannot renew MFA from before recovery');
select throws_ok($$select public.platform_dashboard('',1)$$,'42501',null,'previous MFA cannot read the platform dashboard after recovery');
select throws_ok($$select pg_temp.prepare_platform_gym(14,'expiring-studio')$$,'42501',null,'previous MFA cannot write after recovery');
select is(pg_temp.platform_session(1,'aal2',false,false,null),pg_temp.platform_id(1),'missing MFA timestamp has the correct identity');
select is(public.platform_access()->>'kind','step_up','missing MFA timestamp denies platform permission');
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'fresh MFA for the authorized recovery actor');
select is(pg_temp.prepare_platform_gym(14,'expiring-studio'),'created','second invitation staged for lifecycle checks');
reset role;
update studio_private.platform_invitations set expires_at=now()-interval '1 second' where request_id=pg_temp.platform_id(14);
insert into platform_fixture select gym_id,id,null from studio_private.platform_invitations where request_id=pg_temp.platform_id(14);
set local role authenticated;
select is(pg_temp.platform_session(2,'aal1'),pg_temp.platform_id(2),'recipient is allowed to use an ordinary verified session');
select is(public.platform_accept((select invitation from platform_fixture where revision is null),'First Admin'),
  'expired','expired invitation cannot be redeemed');
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'platform operator replaces expired invitation');
select is(public.platform_manage_invitation((select gym from platform_fixture where revision is null),
  pg_temp.platform_id(15),(select invitation from platform_fixture where revision is null),'unconfirmed@example.test','issue'),
  'issued','expired invitation can be replaced');
select is(public.platform_manage_invitation((select gym from platform_fixture where revision is null),
  pg_temp.platform_id(15),(select invitation from platform_fixture where revision is null),'unconfirmed@example.test','issue'),
  'unchanged','replacement is retry-safe');
reset role;
update platform_fixture set invitation = (select id from studio_private.platform_invitations where request_id=pg_temp.platform_id(15))
  where revision is null;
set local role authenticated;
select is(pg_temp.platform_session(4),pg_temp.platform_id(4),'unconfirmed Auth subject');
select throws_ok($$select public.platform_accept((select invitation from platform_fixture where revision is null),'First Admin')$$,
  '42501',null,'verified email is required at the database boundary');
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'operator can cancel a pending invitation');
select is(public.platform_manage_invitation((select gym from platform_fixture where revision is null),
  null,(select invitation from platform_fixture where revision is null),null,'cancel'),'cancelled','cancels current invitation');
select is(public.platform_manage_invitation((select gym from platform_fixture where revision is null),
  null,(select invitation from platform_fixture where revision is null),null,'cancel'),'unchanged','cancellation can be safely retried');
reset role;
select is((select count(*)::int from public.gym_members where gym_id=(select gym from platform_fixture where revision is not null)),1,'exactly one initial Admin');
select is((select full_name from public.profiles where id=pg_temp.platform_id(2)),'First Admin','replay never overwrites recipient profile');
select ok(exists(select 1 from studio_private.platform_audit where action='operator_recovered' and reason_code='OPS-1206')
  and not exists (select 1 from studio_private.platform_audit where action='invitation_accepted' and gym_id=(select gym from platform_fixture where revision is null)),
  'audit preserves trusted transitions and no fake acceptance exists');
update auth.mfa_factors set status='unverified' where user_id=pg_temp.platform_id(1);
set local role authenticated;
select is(pg_temp.platform_session(1),pg_temp.platform_id(1),'signed aal2 token persists after factor removal');
select is(public.platform_access()->>'kind','step_up','removing the last verified TOTP invalidates platform access');
reset role;
select * from finish();
rollback;
