begin;
create function pg_temp.group_id(n int) returns uuid language sql immutable
as $$ select ('73140000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.group_actor(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.group_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.group_id(n),'role','authenticated','is_anonymous',false)::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
select pg_temp.group_id(n),'group-fixture-'||n||'@example.test',now() from generate_series(1,4)n;
insert into public.gyms(id,name,slug,status) values(pg_temp.group_id(11),'Announcements fixture','group-fixture','active'),
  (pg_temp.group_id(12),'Other group fixture','group-other','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.group_id(11),pg_temp.group_id(1),'gym_admin','active'),(pg_temp.group_id(11),pg_temp.group_id(2),'member','active'),
  (pg_temp.group_id(11),pg_temp.group_id(3),'member','active'),(pg_temp.group_id(12),pg_temp.group_id(4),'gym_admin','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.group_id(11),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name) values
  (pg_temp.group_id(21),pg_temp.group_id(11),pg_temp.group_id(2),'GROUP-A','Group member A'),
  (pg_temp.group_id(22),pg_temp.group_id(11),pg_temp.group_id(3),'GROUP-B','Group member B'),
  (pg_temp.group_id(23),pg_temp.group_id(12),null,'GROUP-FOREIGN','Foreign member');
set local role authenticated;
select pg_temp.group_actor(1);
do $$
declare g uuid:=pg_temp.group_id(11); list uuid:=pg_temp.group_id(31); notice uuid:=pg_temp.group_id(41);
  day date:=(now() at time zone 'UTC')::date; saved jsonb;
begin
  if save_announcement_group(g,list,null,'Evening group',array['GROUP-FOREIGN'],false)<>'invalid_members'
    then raise exception 'Group accepted a foreign member'; end if;
  if save_announcement_group(g,list,null,'Evening group',array['GROUP-A','GROUP-A'],false)<>'invalid_members'
    then raise exception 'Group accepted a duplicate member'; end if;
  if save_announcement_group(g,list,null,'Evening group',array['GROUP-A'],false)<>'saved'
    then raise exception 'Group create failed'; end if;
  if save_announcement_group(g,pg_temp.group_id(32),null,'evening group',array['GROUP-A'],false)<>'duplicate'
    then raise exception 'Duplicate active group name was accepted'; end if;
  saved:=announcement_groups(g,list);
  if saved#>'{0,numbers}'<>'["GROUP-A"]'::jsonb then raise exception 'Incorrect group audience'; end if;
  if announcement_write(g,notice,'create',null,jsonb_build_object('title','Group announcement fixture','message','Synthetic text',
    'audience','selected','plan','','numbers',saved#>'{0,numbers}','starts',day,'expires',day+1))<>'saved'
    then raise exception 'Saved group did not feed announcement draft'; end if;
  if save_announcement_group(g,list,1,'Evening group',array['GROUP-B'],false)<>'saved'
    then raise exception 'Group revision edit failed'; end if;
  if save_announcement_group(g,list,1,'Old group',array['GROUP-A'],false)<>'stale'
    then raise exception 'Stale group edit was accepted'; end if;
  if announcement_write(g,notice,'publish',1,'{}')<>'published'
    then raise exception 'Draft did not publish its saved audience'; end if;
  if save_announcement_group(g,list,2,null,null,true)<>'archived' then raise exception 'Group archive failed'; end if;
end $$;
select pg_temp.group_actor(2);
do $$ begin
  perform announcement_groups(pg_temp.group_id(11),null);
  raise exception 'Member read staff audience groups';
exception when insufficient_privilege then null; end $$;
select pg_temp.group_actor(4);
do $$ begin
  perform announcement_groups(pg_temp.group_id(11),pg_temp.group_id(31));
  raise exception 'Admin queried foreign audience group';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if (select archived_at from studio_private.announcement_groups where id=pg_temp.group_id(31)) is null
    or (select count(*) from studio_private.announcement_group_members where group_id=pg_temp.group_id(31))<>1
    or (select count(*) from studio_private.communication_events where gym_id=pg_temp.group_id(11)
      and kind='announcement_published' and recipient=pg_temp.group_id(2))<>1
    or exists(select from studio_private.communication_events where gym_id=pg_temp.group_id(11)
      and kind='announcement_published' and recipient=pg_temp.group_id(3))
    then raise exception 'Group editing or archiving rewrote the audience snapshot'; end if;
end $$;
rollback;
