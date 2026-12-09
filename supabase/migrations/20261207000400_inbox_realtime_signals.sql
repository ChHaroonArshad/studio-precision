-- Replicate only a scoped change counter. Persisted inbox content stays in its private table.
create table studio_private.inbox_signals (
  gym_id uuid not null,
  recipient uuid not null,
  recipient_role text not null check (recipient_role in ('gym_admin','trainer','member')),
  revision bigint not null default 1 check (revision>0),
  primary key (gym_id,recipient,recipient_role)
);
alter table studio_private.inbox_signals enable row level security;
revoke all on studio_private.inbox_signals from public,anon,authenticated,service_role;
grant select on studio_private.inbox_signals to authenticated;
grant select (gym_id,recipient,recipient_role,revision),insert (gym_id,recipient,recipient_role),update (revision)
  on studio_private.inbox_signals to studio_communication_owner;

create policy inbox_signal_recipient on studio_private.inbox_signals for select to authenticated using (
  recipient=(select studio_private.request_user_id())
  and studio_private.has_active_gym_access(gym_id,recipient_role)
  and (recipient_role<>'member' or exists (
    select 1 from public.members m where m.gym_id=inbox_signals.gym_id and m.status='active'
  ))
);
create policy inbox_signal_writer on studio_private.inbox_signals for all to studio_communication_owner
  using (true) with check (true);

create function studio_private.bump_inbox_signal()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into studio_private.inbox_signals(gym_id,recipient,recipient_role)
    select distinct n.gym_id,n.recipient,n.recipient_role from signal_new n
    where n.visible and n.read_at is null order by n.gym_id,n.recipient,n.recipient_role
    on conflict(gym_id,recipient,recipient_role) do update set revision=inbox_signals.revision+1;
  else
    insert into studio_private.inbox_signals(gym_id,recipient,recipient_role)
    select distinct n.gym_id,n.recipient,n.recipient_role from signal_new n join signal_old o using (id)
    where (n.visible,n.read_at) is distinct from (o.visible,o.read_at) order by n.gym_id,n.recipient,n.recipient_role
    on conflict(gym_id,recipient,recipient_role) do update set revision=inbox_signals.revision+1;
  end if;
  return null;
end $$;
revoke all on function studio_private.bump_inbox_signal() from public,anon,authenticated,service_role;
create trigger communication_inbox_signal_insert after insert on studio_private.communication_events
  referencing new table as signal_new for each statement execute function studio_private.bump_inbox_signal();
create trigger communication_inbox_signal_update after update on studio_private.communication_events
  referencing new table as signal_new old table as signal_old for each statement execute function studio_private.bump_inbox_signal();

grant studio_communication_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_communication_owner;
alter function studio_private.bump_inbox_signal() owner to studio_communication_owner;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;

-- Ordinary PostgreSQL test installations may have no managed publication.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables)
    and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='studio_private' and tablename='inbox_signals') then
    alter publication supabase_realtime add table studio_private.inbox_signals;
  end if;
end $$;
