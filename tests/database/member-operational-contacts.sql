begin;
create function pg_temp.contact_id(n int) returns uuid language sql immutable
  as $$ select ('71990000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.contact_actor(n int, anonymous boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.contact_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.contact_id(n),
      'role','authenticated','is_anonymous',anonymous)::text,true);
end $$;

insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.contact_id(n),'contact-auth-'||n||'@example.test',now() from generate_series(1,4) n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.contact_id(11),'Contact fixture','contact-fixture','active'),
  (pg_temp.contact_id(12),'Other contact gym','contact-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.contact_id(11),pg_temp.contact_id(1),'gym_admin','active'),
  (pg_temp.contact_id(11),pg_temp.contact_id(2),'member','active'),
  (pg_temp.contact_id(11),pg_temp.contact_id(3),'trainer','active'),
  (pg_temp.contact_id(12),pg_temp.contact_id(4),'gym_admin','active');
insert into public.members(id,gym_id,user_id,member_number,full_name,contact_email,contact_phone) values
  (pg_temp.contact_id(21),pg_temp.contact_id(11),pg_temp.contact_id(2),'C-21','Linked contact','shared@example.test','+442079460958'),
  (pg_temp.contact_id(22),pg_temp.contact_id(11),null,'C-22','Absent contact',null,null),
  (pg_temp.contact_id(23),pg_temp.contact_id(12),null,'C-23','Other gym contact','shared@example.test','+442079460958');
insert into public.members(id,gym_id,member_number,full_name,status,contact_email)
  values(pg_temp.contact_id(24),pg_temp.contact_id(11),'C-24','Archived contact','archived','archive@example.test');
insert into public.trainer_assignments(gym_id,member_id,trainer_id)
  values(pg_temp.contact_id(11),pg_temp.contact_id(21),pg_temp.contact_id(3));

set local role authenticated;
select pg_temp.contact_actor(1);
do $admin$
declare g uuid:=pg_temp.contact_id(11); m uuid:=pg_temp.contact_id(21); touched int; result jsonb;
begin
  insert into public.members(gym_id,member_number,full_name,contact_email,contact_phone)
    values(g,'C-25','Duplicate household','shared@example.test','+442079460958');
  update public.members set contact_phone='+442079460999' where gym_id=g and id=m;
  get diagnostics touched = row_count;
  if touched<>1 then raise exception 'Gym Admin contact update did not write exactly once'; end if;
  update public.members set contact_email=null where id in (pg_temp.contact_id(23),pg_temp.contact_id(24));
  if found then raise exception 'Foreign or archived contact could be altered'; end if;
  if exists (select id from public.members where contact_email='shared@example.test' and gym_id<>g)
    then raise exception 'Foreign gym operational contact leaked'; end if;
  result:=public.admin_member_directory(g,'{"search":"(20) 7946","status":"active","contact":"provided"}',1);
  if result->'supports_contact' <> 'true'::jsonb or jsonb_array_length(result->'rows')<>2
    or not result->'rows' @> '[{"contact_phone":"+442079460999"}]'::jsonb
    then raise exception 'Phone search did not return the two scoped matching rows'; end if;
  result:=public.admin_member_directory(g,'{"contact":"missing"}',1);
  if jsonb_array_length(result->'rows')<>1 or result#>>'{rows,0,member_number}'<>'C-22'
    then raise exception 'Contact-presence filtering is incorrect'; end if;
  result:=public.admin_member_directory(g,'{"search":"SHARED@example.test"}',1);
  if jsonb_array_length(result->'rows')<>2 then raise exception 'Email lookup returned incorrect rows'; end if;
  begin
    perform public.admin_member_directory(pg_temp.contact_id(12),'{}',1);
    raise exception 'Cross-gym contact RPC authorized';
  exception when insufficient_privilege then null; end;
  begin
    update public.members set contact_phone='+44 (20) 79460999' where id=m;
    raise exception 'Non-normalized phone stored';
  exception when check_violation then null; end;
  begin
    update public.members set contact_email='Wrong' where id=m;
    raise exception 'Invalid email stored';
  exception when check_violation then null; end;
  begin
    update public.members set user_id=pg_temp.contact_id(1),contact_email=null where id=m;
    raise exception 'Protected identity changed';
  exception when insufficient_privilege then null; end;
  if (select contact_email from public.members where id=m) is distinct from 'shared@example.test'
    then raise exception 'Invalid writes altered the existing contact'; end if;
end $admin$;

select pg_temp.contact_actor(2);
do $member$
begin
  if (select count(contact_phone) from public.members)<>1 or
     (select contact_email from public.members) is distinct from 'shared@example.test'
    then raise exception 'Member contact access is not self-only'; end if;
  update public.members set contact_email='new@example.test' where id=pg_temp.contact_id(21);
  if found then raise exception 'Member altered contact details through the Admin grant'; end if;
  begin
    perform public.admin_member_directory(pg_temp.contact_id(11),'{}',1);
    raise exception 'Member called Admin contact RPC';
  exception when insufficient_privilege then null; end;
end $member$;

select pg_temp.contact_actor(3);
do $$
declare assigned jsonb;
begin
  select to_jsonb(m) into assigned from public.trainer_assignment_members(
    pg_temp.contact_id(11),null,pg_temp.contact_id(21)) m;
  if assigned is null or assigned ?| array['contact_email','contact_phone'] then
    raise exception 'Trainer assignment either changed or contains contact details';
  end if;
  if exists(select contact_phone from public.members) then raise exception 'Trainer can read operational contacts'; end if;
end $$;
select pg_temp.contact_actor(1,true);
do $$ begin
  if exists(select contact_email from public.members) then raise exception 'Anonymous Auth read a contact'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
  perform contact_email from public.members;
  raise exception 'Public role gained contact access';
exception when insufficient_privilege then null; end $$;

reset role;
update public.gym_members set status='revoked' where user_id=pg_temp.contact_id(1);
set local role authenticated;
select pg_temp.contact_actor(1);
do $$ begin
  if exists(select contact_phone from public.members) then raise exception 'Revoked Admin read a contact'; end if;
end $$;
reset role;
update public.gyms set status='suspended' where id=pg_temp.contact_id(11);
set local role authenticated;
select pg_temp.contact_actor(2);
do $$ begin
  if exists(select contact_email from public.members) then raise exception 'Member read a suspended gym contact'; end if;
end $$;
rollback;
