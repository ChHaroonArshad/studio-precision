grant studio_communication_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_communication_owner;
set role studio_communication_owner;

create or replace function studio_private.comm_source_current(p_event studio_private.communication_events) returns boolean
language sql stable set search_path='' as $$
  select (p_event.expires_at is null or p_event.expires_at>statement_timestamp())
    and case
      when p_event.kind in ('class_reminder','booking_confirmed','class_rescheduled') and p_event.recipient_role='member'
        then exists(select from public.class_bookings b join public.class_sessions s on (s.gym_id,s.id)=(b.gym_id,b.session_id)
          where b.gym_id=p_event.gym_id and b.id=p_event.source_id and b.cancelled_at is null
          and s.cancelled_at is null and s.starts_at>statement_timestamp()
          and (p_event.source_time is null or s.starts_at=p_event.source_time))
      when p_event.kind in ('membership_expiring','membership_expired')
        then exists(select from public.membership_assignments t
          join public.gym_settings s on s.gym_id=t.gym_id
          left join studio_private.communication_rules r on r.gym_id=t.gym_id
          cross join lateral (select (statement_timestamp() at time zone s.timezone)::date as local_day) clock
          where (t.gym_id,t.member_id,t.id)=(p_event.gym_id,p_event.member_id,p_event.source_id) and t.access_state='available'
            -- A deferred or retried delivery must still match the saved day and the current gym schedule.
            and p_event.occurrence=clock.local_day::text
            and (t.ends_before-clock.local_day)=any(coalesce(r.membership_days,array[7,3,0]::smallint[]))
            and not exists(select from public.membership_assignments n where (n.gym_id,n.member_id)=(t.gym_id,t.member_id)
              and n.access_state='available' and n.id<>t.id and n.starts_on<=t.ends_before and n.ends_before>t.ends_before))
      when p_event.kind='billing_due' then
        coalesce((select r.billing_reminders from studio_private.communication_rules r where r.gym_id=p_event.gym_id),false)
        and studio_private.comm_outstanding(p_event.gym_id,p_event.source_id)
      when p_event.kind='workout_assigned' then exists(select from public.workout_assignments w
        where (w.gym_id,w.id)=(p_event.gym_id,p_event.source_id) and w.ended_at is null)
      when p_event.kind='trainer_assigned' then exists(select from public.trainer_assignments t
        where (t.gym_id,t.id)=(p_event.gym_id,p_event.source_id) and t.ended_at is null)
      else true end
$$;

reset role;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;
