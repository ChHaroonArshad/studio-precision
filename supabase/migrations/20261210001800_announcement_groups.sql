create table studio_private.announcement_groups (
  gym_id uuid not null references public.gyms(id),
  id uuid not null,
  name text not null check(name=btrim(name) and length(name) between 1 and 100),
  revision integer not null default 1 check(revision>0),
  archived_at timestamptz,
  primary key(gym_id,id)
);
create unique index active_announcement_group_name on studio_private.announcement_groups(gym_id,lower(name)) where archived_at is null;
create table studio_private.announcement_group_members (
  gym_id uuid not null,
  group_id uuid not null,
  member_id uuid not null,
  primary key(gym_id,group_id,member_id),
  foreign key(gym_id,group_id) references studio_private.announcement_groups(gym_id,id) on delete restrict,
  foreign key(gym_id,member_id) references public.members(gym_id,id) on delete restrict
);
alter table studio_private.announcement_groups enable row level security;
alter table studio_private.announcement_group_members enable row level security;
revoke all on studio_private.announcement_groups,studio_private.announcement_group_members from public,anon,authenticated,service_role;
grant select(gym_id,id,name,revision,archived_at),insert(gym_id,id,name),update(name,revision,archived_at)
  on studio_private.announcement_groups to studio_announcement_writer;
grant select(gym_id,group_id,member_id),insert(gym_id,group_id,member_id),delete
  on studio_private.announcement_group_members to studio_announcement_writer;
create policy announcement_groups_admin on studio_private.announcement_groups for all to studio_announcement_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin')) with check(studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy announcement_group_roster_admin on studio_private.announcement_group_members for all to studio_announcement_writer
  using(studio_private.has_active_gym_access(gym_id,'gym_admin')) with check(studio_private.has_active_gym_access(gym_id,'gym_admin'));

grant studio_announcement_writer to current_user with inherit false,set true;
grant create on schema studio_private to studio_announcement_writer;
set role studio_announcement_writer;

create function studio_private.announcement_groups(p_gym uuid,p_group uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app') then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) from (
    select g.id,g.name,g.revision,
      (select coalesce(array_agg(m.member_number order by m.member_number),'{}'::text[])
        from studio_private.announcement_group_members gm join public.members m on (m.gym_id,m.id)=(gm.gym_id,gm.member_id)
        where (gm.gym_id,gm.group_id)=(g.gym_id,g.id) and (p_group is null or m.status='active')) as numbers
    from studio_private.announcement_groups g where g.gym_id=p_gym and g.archived_at is null
      and (p_group is null or g.id=p_group)
    order by g.name,g.id limit 100
  ) q);
end $$;

create function studio_private.save_announcement_group(p_gym uuid,p_group uuid,p_revision integer,p_name text,p_numbers text[],p_archive boolean) returns text
language plpgsql volatile security definer set search_path='' as $$
declare label text:=btrim(p_name); members uuid[];
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app') then raise insufficient_privilege; end if;
  if p_group is null or p_archive is null or (p_archive and p_revision is null) then return 'invalid'; end if;
  if p_archive then
    update studio_private.announcement_groups set archived_at=clock_timestamp(),revision=revision+1
      where (gym_id,id,revision)=(p_gym,p_group,p_revision) and archived_at is null;
    return case when found then 'archived' else 'stale' end;
  end if;
  if label is null or length(label) not between 1 and 100 or p_numbers is null or cardinality(p_numbers) not between 1 and 50
    or exists(select from unnest(p_numbers) n where n is null or length(n) not between 1 and 60 or n<>btrim(n)) then return 'invalid'; end if;
  select array_agg(m.id) into members from public.members m where m.gym_id=p_gym and m.status='active' and m.member_number=any(p_numbers);
  if coalesce(cardinality(members),0)<>cardinality(p_numbers) then return 'invalid_members'; end if;
  if p_revision is null then
    insert into studio_private.announcement_groups(gym_id,id,name) values(p_gym,p_group,label);
  else
    update studio_private.announcement_groups set name=label,revision=revision+1
      where (gym_id,id,revision)=(p_gym,p_group,p_revision) and archived_at is null;
    if not found then return 'stale'; end if;
    delete from studio_private.announcement_group_members where (gym_id,group_id)=(p_gym,p_group);
  end if;
  insert into studio_private.announcement_group_members(gym_id,group_id,member_id)
    select p_gym,p_group,id from unnest(members) id;
  return 'saved';
exception when unique_violation then return 'duplicate';
end $$;
reset role;
revoke create on schema studio_private from studio_announcement_writer;
revoke studio_announcement_writer from current_user;

create function public.announcement_groups(p_gym uuid,p_group uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.announcement_groups($1,$2) $$;
create function public.save_announcement_group(p_gym uuid,p_group uuid,p_revision integer,p_name text,p_numbers text[],p_archive boolean) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.save_announcement_group($1,$2,$3,$4,$5,$6) $$;
revoke all on function public.announcement_groups(uuid,uuid),studio_private.announcement_groups(uuid,uuid),
  public.save_announcement_group(uuid,uuid,integer,text,text[],boolean),studio_private.save_announcement_group(uuid,uuid,integer,text,text[],boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.announcement_groups(uuid,uuid),studio_private.announcement_groups(uuid,uuid),
  public.save_announcement_group(uuid,uuid,integer,text,text[],boolean),studio_private.save_announcement_group(uuid,uuid,integer,text,text[],boolean)
  to authenticated;
