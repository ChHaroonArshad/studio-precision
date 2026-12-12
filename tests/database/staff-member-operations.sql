begin;
create function pg_temp.staff_id(n int) returns uuid language sql immutable
as $$ select ('72610000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.staff_actor(n int,anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.staff_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.staff_id(n),'role','authenticated','is_anonymous',anon)::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
select pg_temp.staff_id(n),'staff-fixture-'||n||'@example.test',now() from generate_series(1,5)n;
insert into public.gyms(id,name,slug,status) values
  (pg_temp.staff_id(11),'Staff fixture','staff-operations-1','active'),
  (pg_temp.staff_id(12),'Other gym','staff-operations-2','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.staff_id(11),pg_temp.staff_id(1),'gym_admin','active'),
  (pg_temp.staff_id(11),pg_temp.staff_id(2),'trainer','active'),
  (pg_temp.staff_id(11),pg_temp.staff_id(3),'member','active'),
  (pg_temp.staff_id(11),pg_temp.staff_id(4),'trainer','active'),
  (pg_temp.staff_id(12),pg_temp.staff_id(5),'trainer','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.staff_id(11),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name,contact_email) values
  (pg_temp.staff_id(21),pg_temp.staff_id(11),pg_temp.staff_id(3),'STAFF-21','Current assigned member','member-private@example.test'),
  (pg_temp.staff_id(22),pg_temp.staff_id(11),null,'STAFF-22','Different trainer member',null);
insert into public.trainer_assignments(gym_id,member_id,trainer_id) values
  (pg_temp.staff_id(11),pg_temp.staff_id(21),pg_temp.staff_id(2)),(pg_temp.staff_id(11),pg_temp.staff_id(22),pg_temp.staff_id(4));
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits,benefits)
  values(pg_temp.staff_id(31),pg_temp.staff_id(11),'Membership fixture',1,1000,'USD',2,array['Original benefit']);
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits,purchased_benefits)
  values(pg_temp.staff_id(41),pg_temp.staff_id(11),pg_temp.staff_id(21),pg_temp.staff_id(31),
    (now() at time zone 'UTC')::date-25,'Membership fixture',1,1000,'USD',2,array['Original benefit']);
insert into public.attendance(gym_id,member_id,timezone,checked_in_at)
  values(pg_temp.staff_id(11),pg_temp.staff_id(21),'UTC',now()-interval '1 day');
insert into public.class_types(id,gym_id,title,description,duration_minutes,capacity,trainer_id)
  values(pg_temp.staff_id(51),pg_temp.staff_id(11),'Archive fixture','','30',5,pg_temp.staff_id(2));
insert into public.class_sessions(id,gym_id,type_id,trainer_id,instructor,title,description,timezone,starts_at,ends_at,capacity)
  select pg_temp.staff_id(51+n),pg_temp.staff_id(11),pg_temp.staff_id(51),pg_temp.staff_id(2),
    'Trainer fixture','Archive fixture','','UTC',now()+make_interval(days=>n),now()+make_interval(days=>n,mins=>30),5
    from (values(-1),(1)) as x(n);
insert into public.class_bookings(gym_id,session_id,member_id,booked_at,request_id)
  select pg_temp.staff_id(11),pg_temp.staff_id(n),pg_temp.staff_id(21),now()-interval '2 days',gen_random_uuid() from (values(50),(52)) as x(n);

set local role authenticated;
select pg_temp.staff_actor(1);
do $$
declare g uuid:=pg_temp.staff_id(11); coach uuid:=pg_temp.staff_id(2); pupil uuid:=pg_temp.staff_id(21); version timestamptz;
  history jsonb;
begin
  insert into trainer_operational_profiles(gym_id,trainer_id,specialty,contact_email,experience_years)
  values(g,coach,'Strength','trainer-private@example.test',0),(g,pg_temp.staff_id(4),'Mobility',null,7);
  update trainer_operational_profiles set qualifications='Synthetic certification' where (gym_id,trainer_id)=(g,coach);
  if not found then raise exception 'Admin profile was not updated'; end if;
  begin
    insert into trainer_operational_profiles(gym_id,trainer_id,specialty) values(g,pg_temp.staff_id(3),'not a trainer');
    raise exception 'Non-trainer profile inserted';
  exception when insufficient_privilege then null; end;
  begin
    insert into trainer_operational_profiles(gym_id,trainer_id,specialty) values(pg_temp.staff_id(12),pg_temp.staff_id(5),'other gym');
    raise exception 'Foreign profile inserted';
  exception when insufficient_privilege then null; end;
  begin
    update trainer_operational_profiles set trainer_id=pg_temp.staff_id(4) where (gym_id,trainer_id)=(g,coach);
    raise exception 'Protected trainer identity changed';
  exception when insufficient_privilege then null; end;
  begin
    update trainer_operational_profiles set experience_years=-1 where (gym_id,trainer_id)=(g,coach);
    raise exception 'Bad experience stored';
  exception when check_violation then null; end;
  select updated_at into version from public.members where id=pupil;
  update public.membership_plans set name='Revised plan',description='Catalogue wording'
    where id=pg_temp.staff_id(31);
  if not found then raise exception 'Catalogue presentation change denied'; end if;
  if (select plan_name from public.membership_assignments where id=pg_temp.staff_id(41))<>'Membership fixture'
    or (select purchased_benefits from public.membership_assignments where id=pg_temp.staff_id(41))<>array['Original benefit']
    then raise exception 'Plan edit changed purchased history'; end if;
  begin
    update public.membership_plans set price_minor=1234,duration_months=3 where id=pg_temp.staff_id(31);
    raise exception 'Financial plan terms were editable';
  exception when insufficient_privilege then null; end;
  insert into public.gym_receipt_profiles(gym_id,issuer_name,premises) values(g,'Original issuer','Original test premises');
  if public.recognize_billing_obligation(g,pg_temp.staff_id(41))<>'recognized' then raise exception 'Could not recognize fixture obligation'; end if;
  if public.record_manual_payment(g,pg_temp.staff_id(41),pg_temp.staff_id(61),500,'external_card','EXT-4242424242424242','',null)<>'invalid_card_reference'
    then raise exception 'Card-number-shaped reference accepted'; end if;
  if public.record_manual_payment(g,pg_temp.staff_id(41),pg_temp.staff_id(61),500,'external_card','EXT-RECEIPT-01','',null)<>'recorded'
    then raise exception 'Valid external record rejected'; end if;
  if public.record_manual_payment(g,pg_temp.staff_id(41),pg_temp.staff_id(61),500,'external_card','EXT-RECEIPT-01','',null)<>'unchanged'
    then raise exception 'Card retry not idempotent'; end if;
  if public.record_manual_payment(g,pg_temp.staff_id(41),pg_temp.staff_id(62),250,'external_card','ext-receipt-01','',null)<>'duplicate_reference'
    then raise exception 'Duplicate external reference accepted'; end if;
  if public.record_manual_payment(g,pg_temp.staff_id(41),pg_temp.staff_id(63),501,'external_card','EXT-RECEIPT-02','',null)<>'overpayment'
    then raise exception 'External record exceeded recognized balance'; end if;
  update public.gym_receipt_profiles set issuer_name='New issuer',premises='New premises' where gym_id=g;
  if (select count(gym_id) from public.gym_receipt_profiles)<>1 then raise exception 'Receipt issuer crossed scope'; end if;
  history:=public.admin_payment_history(g,'',null,null,'external_card','all','newest',0);
  if history#>>'{entries,0,method}'<>'external_card' or history#>>'{entries,0,amount_minor}'<>'500' then raise exception 'Card ledger filter missed the record'; end if;
  if public.payment_receipt(g,(history#>>'{entries,0,id}')::uuid)->>'issuer_name'<>'Original issuer' then raise exception 'Receipt read used live issuer details'; end if;
  if archive_member(g,pupil,version-interval '1 second','stale') <> 'stale'
    then raise exception 'Stale archive mutation accepted'; end if;
  begin
    update public.members set status='archived' where id=pupil;
    raise exception 'Direct archive accepted';
  exception when insufficient_privilege then null; end;
end $$;

select pg_temp.staff_actor(2);
do $$
declare result jsonb;
begin
  if (select count(trainer_id) from trainer_operational_profiles)<>1
    or (select qualifications from trainer_operational_profiles)<>'Synthetic certification'
    then raise exception 'Trainer profile reads are not self-only'; end if;
  update trainer_operational_profiles set specialty='forged';
  if found then raise exception 'Trainer edited their own staff profile'; end if;
  result:=trainer_membership_roster(pg_temp.staff_id(11),'current',pg_temp.staff_id(31),7,1);
  if jsonb_array_length(result->'rows')<>1 or result#>>'{rows,0,plan_name}'<>'Membership fixture'
    or (result->'rows'->0) ?| array['contact_email','price_minor','user_id']
    then raise exception 'Filtered trainer projection not appropriately scoped'; end if;
  if jsonb_array_length(trainer_membership_roster(pg_temp.staff_id(11),'Different trainer',null,null,1)->'rows')<>0
    then raise exception 'Unassigned member visible'; end if;
  begin
    perform trainer_membership_roster(pg_temp.staff_id(12),'',null,null,1);
    raise exception 'Cross-gym Trainer roster permitted';
  exception when insufficient_privilege then null; end;
  begin
    perform archive_member(pg_temp.staff_id(11),pg_temp.staff_id(21),now(),'unprivileged');
    raise exception 'Trainer archived a Member';
  exception when insufficient_privilege then null; end;
end $$;

select pg_temp.staff_actor(3);
do $$ begin
  if exists(select trainer_id from trainer_operational_profiles) then raise exception 'Member saw staff contacts'; end if;
  begin
    perform trainer_membership_roster(pg_temp.staff_id(11),'',null,null,1);
    raise exception 'Member queried Trainer roster';
  exception when insufficient_privilege then null; end;
end $$;

select pg_temp.staff_actor(1);
do $$
declare g uuid:=pg_temp.staff_id(11); m uuid:=pg_temp.staff_id(21); version timestamptz;
begin
  select updated_at into version from public.members where id=m;
  if archive_member(g,m,version,'Requested closure')<>'archived' then raise exception 'Archive failed'; end if;
  if archive_member(g,m,version,'Repeated')<>'stale' then raise exception 'Archive replay accepted'; end if;
  if member_archive_details(g,m)->>'reason'<>'Requested closure' then raise exception 'Archive audit failed'; end if;
end $$;

select pg_temp.staff_actor(2);
do $$ begin
  if jsonb_array_length(trainer_membership_roster(pg_temp.staff_id(11),'',null,null,1)->'rows')<>0
    then raise exception 'Archived member still visible to Trainer'; end if;
end $$;
reset role;
do $$ begin
  if (select ended_at from trainer_assignments where member_id=pg_temp.staff_id(21)) is null
    or (select status from members where id=pg_temp.staff_id(21))<>'archived'
    or (select user_id from members where id=pg_temp.staff_id(21))<>pg_temp.staff_id(3)
    or (select count(*) from attendance where member_id=pg_temp.staff_id(21))<>1
    or (select price_minor from membership_assignments where id=pg_temp.staff_id(41))<>1000
    or (select count(*) from payment_entries where member_id=pg_temp.staff_id(21))<>1
    or (select amount_minor from payment_entries where member_id=pg_temp.staff_id(21))<>500
    or (select issuer_name from payment_entries where member_id=pg_temp.staff_id(21))<>'Original issuer'
    or (select issuer_premises from payment_entries where member_id=pg_temp.staff_id(21))<>'Original test premises'
    or (select cancelled_at from class_bookings where session_id=pg_temp.staff_id(50)) is not null
    or (select cancellation_reason from class_bookings where session_id=pg_temp.staff_id(52))<>'member_archived'
    or (select count(*) from studio_private.member_archival_events where member_id=pg_temp.staff_id(21))<>1
    then raise exception 'Archival altered retained data or failed to close future activity'; end if;
end $$;
update public.gym_members set status='revoked' where user_id=pg_temp.staff_id(2);
set local role authenticated;
select pg_temp.staff_actor(2);
do $$ begin
  if exists(select trainer_id from trainer_operational_profiles) then raise exception 'Revoked Trainer saw staff profile'; end if;
  begin
    perform trainer_membership_roster(pg_temp.staff_id(11),'',null,null,1);
    raise exception 'Revoked Trainer saw assignment roster';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
