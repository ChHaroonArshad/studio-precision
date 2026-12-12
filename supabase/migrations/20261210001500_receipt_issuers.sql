create table public.gym_receipt_profiles (
  gym_id uuid primary key references public.gyms(id) on delete restrict,
  issuer_name text not null check(issuer_name=btrim(issuer_name) and length(issuer_name) between 1 and 160),
  premises text not null check(premises=btrim(premises) and length(premises) between 1 and 500),
  updated_at timestamptz not null default statement_timestamp()
);
alter table public.gym_receipt_profiles enable row level security;
revoke all on public.gym_receipt_profiles from public,anon,authenticated,service_role;
grant select(gym_id,issuer_name,premises,updated_at),insert(gym_id,issuer_name,premises),update(issuer_name,premises)
  on public.gym_receipt_profiles to authenticated;
create policy receipt_profile_admin_read on public.gym_receipt_profiles for select to authenticated
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy receipt_profile_admin_create on public.gym_receipt_profiles for insert to authenticated
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy receipt_profile_admin_edit on public.gym_receipt_profiles for update to authenticated
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create trigger receipt_profiles_touch before update on public.gym_receipt_profiles
  for each row execute function studio_private.touch_updated_at();

alter table public.payment_entries add column issuer_name text,
  add column issuer_premises text,
  add constraint complete_receipt_issuer check((issuer_name is null)=(issuer_premises is null));

create role studio_receipt_issuer_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_receipt_issuer_reader to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_receipt_issuer_reader;
grant select(gym_id,issuer_name,premises) on public.gym_receipt_profiles to studio_receipt_issuer_reader;
create policy receipt_issuer_snapshot_read on public.gym_receipt_profiles for select to studio_receipt_issuer_reader using (true);
grant create on schema studio_private to studio_receipt_issuer_reader;
set role studio_receipt_issuer_reader;
create function studio_private.snapshot_receipt_issuer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select issuer_name,premises into new.issuer_name,new.issuer_premises
    from public.gym_receipt_profiles where gym_id=new.gym_id;
  return new;
end $$;
reset role;
revoke create on schema studio_private from studio_receipt_issuer_reader;
revoke studio_receipt_issuer_reader from current_user;
create trigger payment_entries_issuer_snapshot before insert on public.payment_entries
  for each row execute function studio_private.snapshot_receipt_issuer();
revoke all on function studio_private.snapshot_receipt_issuer() from public,anon,authenticated,service_role;

grant select(issuer_name,issuer_premises) on public.payment_entries to studio_payment_operator;
grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
set role studio_payment_operator;

create or replace function studio_private.payment_receipt(p_gym uuid,p_entry uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin'); receipt jsonb;
begin
  if not (admin or studio_private.has_active_gym_access(p_gym,'member')) then raise insufficient_privilege; end if;
  select to_jsonb(row) into receipt from (
    select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,e.recorded_on,
      a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,e.recorded_at,e.timezone,e.issuer_name,e.issuer_premises,
      case when admin then e.memo end as memo,
      case when e.method='online' then 'Online payment service'
        when admin then coalesce(e.recorder_name,'Gym staff (name unavailable)')
        else 'Gym staff' end as recorder_label,
      (select r.id from public.payment_entries r where r.gym_id=e.gym_id and r.reversal_of=e.id) as reversed_by
    from public.payment_entries e join public.membership_assignments a on (a.gym_id,a.member_id,a.id)=(e.gym_id,e.member_id,e.obligation_id)
    join public.members m on (m.gym_id,m.id)=(e.gym_id,e.member_id) where e.gym_id=p_gym and e.id=p_entry
  ) row;
  if not found then raise insufficient_privilege; end if;
  return receipt;
end $$;

reset role;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;
