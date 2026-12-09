alter table public.payment_entries add column recorder_name text check (char_length(recorder_name) between 1 and 120);
grant select (recorder_name) on public.payment_entries to studio_payment_operator;
grant select (id,full_name) on public.profiles to studio_payment_operator;
create policy payment_recorder_own_display_name on public.profiles for select to studio_payment_operator
  using (id=(select studio_private.request_user_id()));

-- Capture the verified staff display name at insertion. Legacy entries retain a null snapshot.
create function studio_private.snapshot_payment_recorder()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.recorder_name:=null;
  if new.method<>'online' and new.recorded_by=studio_private.request_user_id() then
    select nullif(left(btrim(p.full_name),120),'') into new.recorder_name
      from public.profiles p where p.id=new.recorded_by;
  end if;
  return new;
end $$;
revoke all on function studio_private.snapshot_payment_recorder() from public,anon,authenticated,service_role;
create trigger payment_entries_recorder_snapshot before insert on public.payment_entries
  for each row execute function studio_private.snapshot_payment_recorder();

grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
alter function studio_private.snapshot_payment_recorder() owner to studio_payment_operator;
set local role studio_payment_operator;
create or replace function studio_private.payment_receipt(p_gym uuid,p_entry uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin'); receipt jsonb;
begin
  if not (admin or studio_private.has_active_gym_access(p_gym,'member')) then raise insufficient_privilege; end if;
  select to_jsonb(row) into receipt from (
    select e.id,e.obligation_id,e.receipt_number::text,e.amount_minor::text,e.method,e.reference,e.reversal_of,e.recorded_on,
      a.plan_name,a.currency,a.currency_minor_digits,m.full_name,m.member_number,e.recorded_at,e.timezone,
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
