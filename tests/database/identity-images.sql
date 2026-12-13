begin;
create function pg_temp.image_id(n int) returns uuid language sql immutable
as $$ select ('84510000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.image_actor(n int, anonymous boolean default false) returns void language sql as $$
  select set_config('request.jwt.claim.sub',pg_temp.image_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.image_id(n),'role','authenticated','is_anonymous',anonymous)::text,true)
$$;
create temporary table image_tickets (label text primary key, data jsonb not null);
grant select,insert on image_tickets to authenticated;
grant select on image_tickets to studio_exercise_media_verifier;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.image_id(n),'image-local-'||n||'@example.test',now() from generate_series(1,4)n;
insert into public.gyms(id,name,slug,status) values
 (pg_temp.image_id(11),'Image test gym','image-local-one','active'), (pg_temp.image_id(12),'Other gym','image-local-two','active');
insert into public.gym_members(gym_id,user_id,role,status) values
 (pg_temp.image_id(11),pg_temp.image_id(1),'gym_admin','active'), (pg_temp.image_id(11),pg_temp.image_id(2),'member','active'),
 (pg_temp.image_id(12),pg_temp.image_id(3),'gym_admin','active');

set local role authenticated;
select pg_temp.image_actor(1);
insert into image_tickets values
 ('logo',identity_image_reserve('logo',pg_temp.image_id(11),pg_temp.image_id(21),null,repeat('a',64),100)),
 ('profile',identity_image_reserve('profile',null,pg_temp.image_id(22),null,repeat('b',64),100)),
 ('competing',identity_image_reserve('profile',null,pg_temp.image_id(23),null,repeat('c',64),100));
do $$ begin
  if identity_image_current('logo',pg_temp.image_id(11)) is not null
    or identity_image_current('profile',null) is not null then raise exception 'Reserved bytes became visible'; end if;
  if not studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='logo'),true)
    then raise exception 'Creator cannot upload reserved logo'; end if;
  if to_regclass('storage.objects') is not null then
    perform set_config('test.storage.operation','object.upload',true);
    insert into storage.objects(bucket_id,name) select 'studio-identity-images',data->>'path' from image_tickets where label='logo';
    begin
      insert into storage.objects(bucket_id,name) values('studio-identity-images','forged/identity.png');
      raise exception 'Unreserved object upload allowed';
    exception when insufficient_privilege then null; end;
  end if;
  if identity_image_reserve('logo',pg_temp.image_id(11),pg_temp.image_id(21),null,repeat('a',64),100)
    <> (select data from image_tickets where label='logo') then raise exception 'Exact retry created a new target'; end if;
  begin
    perform identity_image_reserve('logo',pg_temp.image_id(11),pg_temp.image_id(21),null,repeat('b',64),100);
    raise exception 'An existing ticket was reused for changed data';
  exception when unique_violation then null; end;
  begin
    perform identity_image_reserve('profile',null,pg_temp.image_id(99),null,repeat('e',64),1048577);
    raise exception 'Oversize upload was reserved';
  exception when invalid_parameter_value then null; end;
  begin
    perform studio_private.identity_image_verify(pg_temp.image_id(21),pg_temp.image_id(1),repeat('a',64),100);
    raise exception 'Ordinary client executed trusted validation';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.image_actor(2);
do $$ begin
  if studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='profile'),false)
    or studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='logo'),false)
    then raise exception 'Another member could read pending bytes'; end if;
  begin
    perform identity_image_reserve('logo',pg_temp.image_id(11),pg_temp.image_id(24),null,repeat('a',64),100);
    raise exception 'Member can replace logo';
  exception when insufficient_privilege then null; end;
end $$;

set local role studio_exercise_media_verifier;
do $$ begin
  if studio_private.identity_image_verify((select (data->>'id')::uuid from image_tickets where label='logo'),pg_temp.image_id(1),repeat('x',64),100)
    then raise exception 'Forged upload digest was accepted'; end if;
  if not studio_private.identity_image_verify((select (data->>'id')::uuid from image_tickets where label='logo'),pg_temp.image_id(1),repeat('a',64),100)
    or not studio_private.identity_image_verify((select (data->>'id')::uuid from image_tickets where label='profile'),pg_temp.image_id(1),repeat('b',64),100)
    then raise exception 'Valid image failed confirmation'; end if;
  if studio_private.identity_image_verify((select (data->>'id')::uuid from image_tickets where label='competing'),pg_temp.image_id(1),repeat('c',64),100)
    then raise exception 'Stale candidate replaced a concurrently verified image'; end if;
end $$;

set local role authenticated;
select pg_temp.image_actor(2);
do $$ begin
  if identity_image_current('profile',null) is not null
    or (identity_image_current('logo',pg_temp.image_id(11))->>'id') is distinct from (select data->>'id' from image_tickets where label='logo')
    or studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='profile'),false)
    or not studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='logo'),false)
    or studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='logo'),true)
    then raise exception 'Verified object access diverges from tenant and self scopes'; end if;
  if to_regclass('storage.objects') is not null then
    perform set_config('test.storage.operation','object.list',true);
    if exists(select from storage.objects where bucket_id='studio-identity-images') then raise exception 'Direct object listing allowed'; end if;
    perform set_config('test.storage.operation','object.get_authenticated',true);
    if not exists(select from storage.objects where bucket_id='studio-identity-images'
      and name=(select data->>'path' from image_tickets where label='logo')) then raise exception 'Verified logo could not be retrieved'; end if;
    update storage.objects set name='tampered.png' where bucket_id='studio-identity-images';
    if found then raise exception 'Ordinary reader rewrote an object'; end if;
  end if;
end $$;
select pg_temp.image_actor(1);
insert into image_tickets values ('replacement',identity_image_reserve('profile',null,pg_temp.image_id(25),
 (select (data->>'id')::uuid from image_tickets where label='profile'),repeat('d',64),110));
set local role studio_exercise_media_verifier;
do $$ begin
  if not studio_private.identity_image_verify((select (data->>'id')::uuid from image_tickets where label='replacement'),pg_temp.image_id(1),repeat('d',64),110)
    then raise exception 'Profile replacement was rejected'; end if;
end $$;
set local role authenticated;
do $$ begin
  if (identity_image_current('profile',null)->>'id') is distinct from (select data->>'id' from image_tickets where label='replacement')
    or studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='profile'),false)
    then raise exception 'Replacement did not revoke retrieval of old bytes'; end if;
end $$;
select pg_temp.image_actor(3);
do $$ begin
  if studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='logo'),false) then raise exception 'Cross-gym object read'; end if;
  begin
    perform identity_image_current('logo',pg_temp.image_id(11));
    raise exception 'Cross-gym logo metadata read';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.image_actor(1,true);
do $$ begin
  perform identity_image_current('profile',null);
  raise exception 'Anonymous Auth can read a profile image';
exception when insufficient_privilege then null; end $$;
reset role;
update public.gyms set status='suspended' where id=pg_temp.image_id(11);
set local role authenticated;
select pg_temp.image_actor(1);
do $$ begin
  if studio_private.identity_image_storage_guard((select data->>'path' from image_tickets where label='logo'),false) then raise exception 'Suspended gym logo leak'; end if;
end $$;
rollback;
