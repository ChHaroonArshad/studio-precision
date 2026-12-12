create table public.trainer_availability (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  trainer_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null,
  revision integer not null default 1 check(revision>0),
  cancelled_at timestamptz,
  foreign key(gym_id,trainer_id) references public.gym_members(gym_id,user_id) on update restrict on delete restrict,
  check(isfinite(starts_at) and isfinite(ends_at) and ends_at>starts_at and ends_at-starts_at<=interval '24 hours'),
  exclude using gist(gym_id with =,trainer_id with =,tstzrange(starts_at,ends_at,'[)') with &&) where(cancelled_at is null)
);
create index trainer_availability_dates on public.trainer_availability(gym_id,trainer_id,starts_at);
alter table public.trainer_availability enable row level security;
revoke all on public.trainer_availability from public,anon,authenticated,service_role;
grant select(id,gym_id,trainer_id,starts_at,ends_at,timezone,revision,cancelled_at) on public.trainer_availability to authenticated;
create policy trainer_availability_staff_read on public.trainer_availability for select to authenticated
  using(studio_private.has_active_gym_access(gym_id,'gym_admin')
    or (trainer_id=(select auth.uid()) and studio_private.has_active_gym_access(gym_id,'trainer')));

create role studio_trainer_availability_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_trainer_availability_writer to current_user with inherit false,set true;
grant studio_tenant_policy_reader,studio_class_operator to current_user with inherit true,set false;
grant usage on schema public,studio_private to studio_trainer_availability_writer;
grant execute on function studio_private.has_active_gym_access(uuid,text),studio_private.request_user_id(),
  studio_private.class_wall_instants(timestamp,text) to studio_trainer_availability_writer;
revoke studio_tenant_policy_reader,studio_class_operator from current_user;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_trainer_availability_writer;
grant select(gym_id,timezone) on public.gym_settings to studio_trainer_availability_writer;
grant select(gym_id,user_id,role,status) on public.gym_members to studio_trainer_availability_writer;
grant select(gym_id,trainer_id,starts_at,ends_at,cancelled_at) on public.class_sessions to studio_trainer_availability_writer;
grant select(id,gym_id,trainer_id,starts_at,ends_at,timezone,revision,cancelled_at),
  insert(gym_id,trainer_id,starts_at,ends_at,timezone), update(starts_at,ends_at,timezone,revision,cancelled_at)
  on public.trainer_availability to studio_trainer_availability_writer;
create policy availability_writer_fence on studio_private.trainer_assignment_fences for all to studio_trainer_availability_writer using(true) with check(true);
create policy availability_writer_clock on public.gym_settings for select to studio_trainer_availability_writer using(true);
create policy availability_writer_staff on public.gym_members for select to studio_trainer_availability_writer using(role='trainer' and status='active');
create policy availability_writer_sessions on public.class_sessions for select to studio_trainer_availability_writer using(true);
create policy availability_writer_read on public.trainer_availability for select to studio_trainer_availability_writer using(true);
create policy availability_writer_insert on public.trainer_availability for insert to studio_trainer_availability_writer with check(cancelled_at is null and revision=1);
create policy availability_writer_update on public.trainer_availability for update to studio_trainer_availability_writer using(cancelled_at is null) with check(true);

grant create on schema studio_private to studio_trainer_availability_writer;
set role studio_trainer_availability_writer;
create function studio_private.save_trainer_availability(p_gym uuid,p_trainer uuid,p_id uuid,p_revision integer,
  p_start timestamp,p_end timestamp,p_start_occurrence text,p_end_occurrence text,p_cancel boolean) returns text
language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); zone text; original_start timestamptz; original_end timestamptz;
  starts timestamptz; ends timestamptz; a timestamptz[]; b timestamptz[];
begin
  if p_trainer is null or not (studio_private.has_active_gym_access(p_gym,'gym_admin')
    or (p_trainer=actor and studio_private.has_active_gym_access(p_gym,'trainer'))) then raise insufficient_privilege; end if;
  if p_cancel is null or (p_cancel and p_id is null) or ((p_id is null)<>(p_revision is null))
    then return 'invalid'; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not (studio_private.has_active_gym_access(p_gym,'gym_admin')
    or (p_trainer=actor and studio_private.has_active_gym_access(p_gym,'trainer'))) then raise insufficient_privilege; end if;
  if not exists(select from public.gym_members where (gym_id,user_id)=(p_gym,p_trainer) and role='trainer' and status='active')
    then return 'trainer_unavailable'; end if;
  if p_id is not null then
    select starts_at,ends_at into original_start,original_end from public.trainer_availability
      where (gym_id,trainer_id,id,revision)=(p_gym,p_trainer,p_id,p_revision) and cancelled_at is null;
    if not found or original_start<=clock_timestamp() then return 'stale'; end if;
  end if;
  if not p_cancel then
    select timezone into zone from public.gym_settings where gym_id=p_gym;
    if zone is null then return 'settings_required'; end if;
    if p_start is null or p_end is null or p_end<=p_start or p_start::date<>p_end::date
      or p_start<timestamp '2000-01-01' or p_end>timestamp '9999-10-01'
      or date_trunc('minute',p_start)<>p_start or date_trunc('minute',p_end)<>p_end
      or coalesce(p_start_occurrence,'') not in ('','earlier','later') or coalesce(p_end_occurrence,'') not in ('','earlier','later')
      then return 'invalid'; end if;
    a:=studio_private.class_wall_instants(p_start,zone);
    b:=studio_private.class_wall_instants(p_end,zone);
    if cardinality(a)=0 or cardinality(b)=0 then return 'invalid_time'; end if;
    if (cardinality(a)>1 and nullif(p_start_occurrence,'') is null)
      or (cardinality(b)>1 and nullif(p_end_occurrence,'') is null) then return 'ambiguous_time'; end if;
    starts:=case when p_start_occurrence='later' then a[cardinality(a)] else a[1] end;
    ends:=case when p_end_occurrence='later' then b[cardinality(b)] else b[1] end;
    if starts<=clock_timestamp() or ends<=starts or ends-starts>interval '24 hours' then return 'invalid'; end if;
  end if;

  -- A changed window cannot orphan a future session that was covered by it.
  if p_id is not null and exists(
    select from public.class_sessions s where (s.gym_id,s.trainer_id)=(p_gym,p_trainer)
      and s.cancelled_at is null and s.starts_at>clock_timestamp()
      and tstzrange(original_start,original_end,'[)') @> tstzrange(s.starts_at,s.ends_at,'[)')
      and (p_cancel or not (tstzrange(starts,ends,'[)') @> tstzrange(s.starts_at,s.ends_at,'[)')))
  ) then return 'booked_conflict'; end if;
  if not p_cancel and exists (
    select from public.class_sessions s where (s.gym_id,s.trainer_id)=(p_gym,p_trainer)
      and s.cancelled_at is null and s.starts_at>clock_timestamp() and (s.starts_at at time zone zone)::date=p_start::date
      and not (tstzrange(starts,ends,'[)') @> tstzrange(s.starts_at,s.ends_at,'[)'))
      and not exists(select from public.trainer_availability w where (w.gym_id,w.trainer_id)=(p_gym,p_trainer)
        and w.cancelled_at is null and w.id is distinct from p_id
        and tstzrange(w.starts_at,w.ends_at,'[)') @> tstzrange(s.starts_at,s.ends_at,'[)'))
  ) then return 'booked_conflict'; end if;

  if p_cancel then
    update public.trainer_availability set cancelled_at=clock_timestamp(),revision=revision+1
      where (gym_id,trainer_id,id,revision)=(p_gym,p_trainer,p_id,p_revision);
  elsif p_id is null then
    insert into public.trainer_availability(gym_id,trainer_id,starts_at,ends_at,timezone)
      values(p_gym,p_trainer,starts,ends,zone);
  else
    update public.trainer_availability set starts_at=starts,ends_at=ends,timezone=zone,revision=revision+1
      where (gym_id,trainer_id,id,revision)=(p_gym,p_trainer,p_id,p_revision);
  end if;
  return case when p_cancel then 'cancelled' else 'saved' end;
exception when exclusion_violation then return 'overlap';
end $$;

create function studio_private.check_class_trainer_window() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare day_start timestamptz; day_end timestamptz;
begin
  if new.cancelled_at is not null or new.trainer_id is null then return new; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(new.gym_id)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  day_start:=date_trunc('day',new.starts_at at time zone new.timezone) at time zone new.timezone;
  day_end:=(date_trunc('day',new.starts_at at time zone new.timezone)+interval '1 day') at time zone new.timezone;
  if exists(select from public.trainer_availability w where (w.gym_id,w.trainer_id)=(new.gym_id,new.trainer_id)
    and w.cancelled_at is null and tstzrange(w.starts_at,w.ends_at,'[)') && tstzrange(day_start,day_end,'[)'))
    and not exists(select from public.trainer_availability w where (w.gym_id,w.trainer_id)=(new.gym_id,new.trainer_id)
      and w.cancelled_at is null and tstzrange(w.starts_at,w.ends_at,'[)') @> tstzrange(new.starts_at,new.ends_at,'[)'))
    then raise exception using errcode='PAV01',message='Outside trainer availability'; end if;
  return new;
end $$;
reset role;
revoke create on schema studio_private from studio_trainer_availability_writer;
revoke studio_trainer_availability_writer from current_user;

create function public.save_trainer_availability(p_gym uuid,p_trainer uuid,p_id uuid,p_revision integer,
  p_start timestamp,p_end timestamp,p_start_occurrence text,p_end_occurrence text,p_cancel boolean) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.save_trainer_availability($1,$2,$3,$4,$5,$6,$7,$8,$9) $$;
create trigger class_trainer_window before insert or update of trainer_id,starts_at,ends_at,timezone on public.class_sessions
  for each row execute function studio_private.check_class_trainer_window();
revoke all on function public.save_trainer_availability(uuid,uuid,uuid,integer,timestamp,timestamp,text,text,boolean),
  studio_private.save_trainer_availability(uuid,uuid,uuid,integer,timestamp,timestamp,text,text,boolean),
  studio_private.check_class_trainer_window() from public,anon,authenticated,service_role;
grant execute on function public.save_trainer_availability(uuid,uuid,uuid,integer,timestamp,timestamp,text,text,boolean),
  studio_private.save_trainer_availability(uuid,uuid,uuid,integer,timestamp,timestamp,text,text,boolean) to authenticated;
