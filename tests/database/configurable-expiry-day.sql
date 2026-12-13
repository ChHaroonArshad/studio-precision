begin;
create function pg_temp.rem_id(n int) returns uuid language sql immutable
as $$ select ('72890000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
create function pg_temp.rem_actor(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',pg_temp.rem_id(n)::text,true),
    set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.rem_id(n),'role','authenticated','is_anonymous',false)::text,true);
end $$;
insert into auth.users(id,email,email_confirmed_at)
select pg_temp.rem_id(n),'expiry-day-'||n||'@example.test',now() from generate_series(1,2)n;
insert into public.gyms(id,name,slug,status) values(pg_temp.rem_id(11),'Expiry day fixture','expiry-day-fixture','active');
insert into public.gym_members(gym_id,user_id,role,status) values
  (pg_temp.rem_id(11),pg_temp.rem_id(1),'gym_admin','active'),(pg_temp.rem_id(11),pg_temp.rem_id(2),'member','active');
insert into public.gym_settings(gym_id,timezone,currency,opening_hours)
  values(pg_temp.rem_id(11),'UTC','USD','[null,null,null,null,null,null,null]');
insert into public.members(id,gym_id,user_id,member_number,full_name)
  values(pg_temp.rem_id(21),pg_temp.rem_id(11),pg_temp.rem_id(2),'EX-21','Expiry fixture');
insert into public.membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.rem_id(31),pg_temp.rem_id(11),'Expiry plan',months,1000,'USD',2
  from generate_series(1,12) months
  cross join lateral (select (now() at time zone 'UTC')::date as day) c
  where ((c.day-make_interval(months=>months))+make_interval(months=>months))::date=c.day
  order by months limit 1;
insert into public.membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
  select pg_temp.rem_id(41),p.gym_id,pg_temp.rem_id(21),p.id,
    ((now() at time zone 'UTC')::date-make_interval(months=>p.duration_months))::date,p.name,p.duration_months,1000,'USD',2
  from public.membership_plans p where p.id=pg_temp.rem_id(31);
do $$ begin
  if (select ends_before from public.membership_assignments where id=pg_temp.rem_id(41))<>(now() at time zone 'UTC')::date
  then raise exception 'Fixture did not land on the current UTC date'; end if;
end $$;

set local role authenticated;
select pg_temp.rem_actor(1);
do $$ begin
  if public.communication_admin(pg_temp.rem_id(11),0,false)#>'{rules,membership_days}' <> '[7,3,0]'::jsonb
    then raise exception 'Unexpected default reminder days'; end if;
  if not public.communication_save_rules(pg_temp.rem_id(11),array[7,3]::smallint[],array[]::smallint[],false,'21:00','08:00')
    then raise exception 'Gym Admin could not disable expiry day'; end if;
end $$;
reset role;
insert into studio_private.communication_channels(gym_id,channel,enabled) values(pg_temp.rem_id(11),'email',true);
do $$ begin
  perform studio_private.comm_plan_reminders();
  if exists(select from studio_private.communication_events where gym_id=pg_temp.rem_id(11) and kind='membership_expired')
    then raise exception 'Disabled expiry-day reminder was enqueued'; end if;
end $$;
set local role authenticated;
select pg_temp.rem_actor(1);
select public.communication_save_rules(pg_temp.rem_id(11),array[7,3,0]::smallint[],array[]::smallint[],false,'00:00','00:00');
select pg_temp.rem_actor(2);
do $$ begin
  perform public.communication_save_rules(pg_temp.rem_id(11),array[]::smallint[],array[]::smallint[],false,'21:00','08:00');
  raise exception 'Member changed gym reminder rules';
exception when insufficient_privilege then null; end $$;
reset role;
savepoint without_external_consent;
set local role studio_communication_worker;
do $$ begin
  perform studio_private.comm_plan_reminders();
  perform studio_private.comm_plan_reminders();
end $$;
reset role;
do $$ begin
  if (select count(*) from studio_private.communication_events where gym_id=pg_temp.rem_id(11)
    and recipient=pg_temp.rem_id(2) and kind='membership_expired')<>1 then raise exception 'Expiry-day reminder missing or duplicated'; end if;
  if exists(select from studio_private.communication_deliveries where gym_id=pg_temp.rem_id(11) and channel='email')
    then raise exception 'Reminder sent without verified opt-in'; end if;
end $$;
rollback to savepoint without_external_consent;

-- Repeat the isolated planning pass after opt-in and use the restricted worker for every transition.
set local role authenticated;
select pg_temp.rem_actor(2);
select public.communication_preference(pg_temp.rem_id(11),'email','service',true);
reset role;
create temporary table expiry_delivery (id uuid primary key);
grant select,insert on expiry_delivery to studio_communication_worker;
grant select on expiry_delivery to authenticated;
savepoint temporary_failure;
set local role studio_communication_worker;
do $$
declare job jsonb;
begin
  if studio_private.comm_plan_reminders()<>1 or studio_private.comm_plan_reminders()<>0 then raise exception 'Expiry plan is not idempotent'; end if;
  job:=studio_private.comm_claim();
  if job->>'kind' is distinct from 'membership_expired' or (job->>'attempt')::integer<>1 then raise exception 'Worker did not claim expiry reminder'; end if;
  insert into expiry_delivery values((job->>'id')::uuid);
  if studio_private.comm_result((job->>'id')::uuid,(job->>'lease')::uuid,'retryable') then raise exception 'Failure was accepted as delivery'; end if;
  if studio_private.comm_result((job->>'id')::uuid,(job->>'lease')::uuid,'accepted') then raise exception 'Old retry lease remained usable'; end if;
end $$;
reset role;
do $$
declare attempt integer;
begin
  for attempt in 2..4 loop
    if not exists(select from studio_private.communication_deliveries where id=(select id from expiry_delivery)
      and state='queued' and attempts=attempt-1 and available_at>clock_timestamp()) then raise exception 'Backoff was skipped'; end if;
    -- Advance only the isolated fixture's wake-up time so the test never waits for backoff.
    update studio_private.communication_deliveries set available_at=clock_timestamp() where id=(select id from expiry_delivery);
    declare job jsonb;
    begin
      set local role studio_communication_worker;
      job:=studio_private.comm_claim();
      if (job->>'attempt')::integer is distinct from attempt then raise exception 'Retry attempt count diverged'; end if;
      perform studio_private.comm_result((job->>'id')::uuid,(job->>'lease')::uuid,'timeout');
      reset role;
    end;
  end loop;
  if not exists(select from studio_private.communication_deliveries where id=(select id from expiry_delivery)
    and state='failed' and attempts=4 and reason='timeout') then raise exception 'Retry cap did not reach the failure state'; end if;
end $$;

set local role authenticated;
select pg_temp.rem_actor(1);
do $$ begin
  if public.communication_resend(pg_temp.rem_id(11),(select id from expiry_delivery)) then raise exception 'Exhausted timeout was manually retried'; end if;
end $$;
reset role;
rollback to savepoint temporary_failure;

savepoint withdraw_external_consent;
set local role studio_communication_worker;
do $$
declare job jsonb;
begin
  perform studio_private.comm_plan_reminders();
  job:=studio_private.comm_claim();
  insert into expiry_delivery values((job->>'id')::uuid);
  if not studio_private.comm_result((job->>'id')::uuid,(job->>'lease')::uuid,'accepted') then raise exception 'Valid synthetic delivery was not accepted'; end if;
end $$;
reset role;
set local role authenticated;
select pg_temp.rem_actor(2);
select public.communication_preference(pg_temp.rem_id(11),'email','service',false);
reset role;
do $$ begin
  if not exists(select from studio_private.communication_deliveries where id=(select id from expiry_delivery)
    and state='cancelled' and reason='consent_withdrawn' and lease_token is null) then raise exception 'Withdrawing consent did not invalidate the active delivery'; end if;
end $$;
rollback to savepoint withdraw_external_consent;

set local role studio_communication_worker;
select studio_private.comm_plan_reminders();
reset role;
set local role authenticated;
select pg_temp.rem_actor(1);
do $$ begin
  perform public.communication_save_rules(pg_temp.rem_id(11),array[7,3]::smallint[],array[]::smallint[],false,'00:00','00:00');
end $$;
reset role;
set local role studio_communication_worker;
do $$ begin
  if studio_private.comm_claim()->>'state' is distinct from 'skipped' then raise exception 'Removed expiry rule still sent a queued reminder'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select from studio_private.communication_deliveries where gym_id=pg_temp.rem_id(11) and channel='email'
    and state='cancelled' and reason='ineligible' and attempts=0) then raise exception 'Stale expiry cancellation was not recorded'; end if;
end $$;
rollback;
