alter table studio_private.communication_rules alter column membership_days set default array[7,3,0]::smallint[];
-- Existing rules implicitly sent on expiry day. Preserve that behavior until an Admin chooses other days.
update studio_private.communication_rules set membership_days=array_append(membership_days,0::smallint)
  where not 0=any(membership_days);

grant studio_communication_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_communication_owner;
set role studio_communication_owner;
create or replace function studio_private.comm_save_rules(p_gym uuid,p_days smallint[],p_minutes smallint[],p_billing boolean,p_start time,p_end time)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app') then raise insufficient_privilege; end if;
  if p_days is null or p_minutes is null or p_billing is null or p_start is null or p_end is null
    or cardinality(p_days)>7 or cardinality(array_remove(p_days,0::smallint))>6 or cardinality(p_minutes)>6
    or exists(select from unnest(p_days) d where d is null or d not between 0 and 30)
    or exists(select from unnest(p_minutes) m where m is null or m not between 15 and 2880)
    then raise invalid_parameter_value; end if;
  insert into studio_private.communication_rules(gym_id,membership_days,class_minutes,billing_reminders,quiet_start,quiet_end)
    values(p_gym,array(select distinct d from unnest(p_days) d order by d desc),
      array(select distinct m from unnest(p_minutes) m order by m desc),p_billing,p_start,p_end)
    on conflict(gym_id) do update set membership_days=excluded.membership_days,class_minutes=excluded.class_minutes,
      billing_reminders=excluded.billing_reminders,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end;
  return true;
end $$;

create or replace function studio_private.comm_admin(p_gym uuid,p_offset integer,p_failed boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin')
    or not studio_private.comm_identity(studio_private.request_user_id(),'in_app') then raise insufficient_privilege; end if;
  if p_offset is null or p_offset not between 0 and 2400 then raise invalid_parameter_value; end if;
  return jsonb_build_object(
    'rules',coalesce((select to_jsonb(r)-'gym_id' from studio_private.communication_rules r where r.gym_id=p_gym),
      '{"membership_days":[7,3,0],"class_minutes":[1440,60],"billing_reminders":false,"quiet_start":"21:00:00","quiet_end":"08:00:00"}'::jsonb),
    'timezone',(select timezone from public.gym_settings where gym_id=p_gym),
    'usage',(select jsonb_agg(jsonb_build_object('channel',ch.channel,'used',ch.used,'enabled',ch.enabled)) from (
      select c.channel,
        coalesce((select enabled from studio_private.communication_channels cfg where (cfg.gym_id,cfg.channel)=(p_gym,c.channel)),false) as enabled,
        (select count(*) from studio_private.communication_delivery_log l where (l.gym_id,l.channel)=(p_gym,c.channel)
          and l.activity='claimed' and l.recorded_at>=date_trunc('day',now(),'UTC')) as used
      from unnest(array['email','sms','whatsapp']) c(channel)
    ) ch),
    'counts',(select jsonb_build_object('queued',count(*) filter(where state in ('queued','leased')),
      'accepted',count(*) filter(where state='accepted'),'failed',count(*) filter(where state='failed'),
      'delivered',count(*) filter(where state='delivered'))
      from studio_private.communication_deliveries where gym_id=p_gym),
    'history',coalesce((select jsonb_agg(to_jsonb(rows) order by rows.updated_at desc,rows.id desc) from (
      select d.id,e.kind,d.channel,d.state,d.attempts,d.generation,d.reason,d.updated_at,
        (select coalesce(jsonb_agg(to_jsonb(l) order by l.recorded_at desc,l.id desc),'[]'::jsonb)
          from (select log.id,log.activity,log.reason,log.recorded_at from studio_private.communication_delivery_log log
            where log.gym_id=d.gym_id and log.delivery_id=d.id order by log.recorded_at desc,log.id desc limit 12) l) as audit
      from studio_private.communication_deliveries d join studio_private.communication_events e on (e.gym_id,e.id)=(d.gym_id,d.event_id)
      where d.gym_id=p_gym and (not coalesce(p_failed,false) or d.state='failed')
      order by d.updated_at desc,d.id desc offset p_offset limit 13
    ) rows),'[]'::jsonb)
  );
end $$;

create or replace function studio_private.comm_plan_reminders() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare event record; total integer:=0;
begin
  for event in
    with clocks as (
      select g.id as gym_id,s.timezone,(now() at time zone s.timezone)::date as day,
        coalesce(r.membership_days,array[7,3,0]::smallint[]) as membership_days,
        coalesce(r.class_minutes,array[1440,60]::smallint[]) as class_minutes,
        coalesce(r.billing_reminders,false) as billing_reminders
      from public.gyms g join public.gym_settings s on s.gym_id=g.id
      left join studio_private.communication_rules r on r.gym_id=g.id where g.status='active'
    ), candidates as (
      select c.gym_id,m.user_id,t.member_id,t.id as source_id,
        case when t.ends_before=c.day then 'membership_expired' else 'membership_expiring' end as kind,
        c.day::text as occurrence,null::timestamptz as source_time,(c.day+1)::timestamp at time zone c.timezone as expires
      from clocks c join public.membership_assignments t on t.gym_id=c.gym_id
      join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
      where t.access_state='available' and t.ends_before between c.day and c.day+30 and t.starts_on<=c.day
        and (t.ends_before-c.day)=any(c.membership_days)
        and not exists(select from public.membership_assignments next_term
          where (next_term.gym_id,next_term.member_id)=(t.gym_id,t.member_id) and next_term.access_state='available' and next_term.id<>t.id
          and next_term.starts_on<=t.ends_before and next_term.ends_before>t.ends_before)
      union all
      select c.gym_id,m.user_id,b.member_id,b.id,'class_reminder',s.revision||':'||lead.minutes,s.starts_at,s.starts_at
      from clocks c join public.class_sessions s on s.gym_id=c.gym_id
      join public.class_bookings b on (b.gym_id,b.session_id)=(s.gym_id,s.id)
      join public.members m on (m.gym_id,m.id)=(b.gym_id,b.member_id)
      cross join lateral (select min(minutes) as minutes from unnest(c.class_minutes) as limits(minutes)
        where s.starts_at-make_interval(mins=>minutes)<=now()) lead
      where lead.minutes is not null and s.starts_at>now() and s.starts_at<=now()+interval '3 days'
        and s.cancelled_at is null and b.cancelled_at is null
      union all
      select c.gym_id,m.user_id,o.member_id,o.term_id,'billing_due','recognized',null::timestamptz,
        (greatest(o.recognized_on,t.starts_on)+7)::timestamp at time zone c.timezone
      from clocks c join studio_private.billing_obligations o on o.gym_id=c.gym_id
      join public.membership_assignments t on (t.gym_id,t.member_id,t.id)=(o.gym_id,o.member_id,o.term_id)
      join public.members m on (m.gym_id,m.id)=(o.gym_id,o.member_id)
      where c.billing_reminders and greatest(o.recognized_on,t.starts_on) between c.day-6 and c.day
        and studio_private.comm_outstanding(c.gym_id,o.term_id)
    )
    select c.* from candidates c
    where c.user_id is not null and studio_private.comm_active(c.gym_id,c.user_id,'member',c.member_id)
      and not exists(select from studio_private.communication_events e where
        (e.gym_id,e.recipient,e.kind,e.source_id,e.occurrence)=(c.gym_id,c.user_id,c.kind,c.source_id,c.occurrence))
    order by c.expires,c.gym_id,c.source_id,c.occurrence limit 250
  loop
    if studio_private.comm_enqueue(event.gym_id,event.user_id,'member',event.kind,event.source_id,event.occurrence,
      event.member_id,event.source_time,event.expires) then total:=total+1; end if;
  end loop;
  return total;
end $$;

reset role;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;
