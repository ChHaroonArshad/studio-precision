-- Reuse the admin-only report role and the roster's definition of current assignments.
grant studio_trainer_directory_reader to current_user with inherit true,set false;
grant execute on function studio_private.trainer_roster(uuid,uuid,boolean,integer,integer) to studio_report_reader;
revoke studio_trainer_directory_reader from current_user;

grant select(trainer_id) on public.class_sessions to studio_report_reader;
grant select(template_id,assigned_at) on public.workout_assignments to studio_report_reader;
grant select(gym_id,id,author_id) on public.workout_templates to studio_report_reader;
create policy report_trainer_templates on public.workout_templates for select to studio_report_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));

create function studio_private.trainer_workload_report(p_gym uuid,p_from date,p_to date,p_trainer uuid,p_offset integer)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  moment timestamptz:=statement_timestamp();
  zone text;
  today date;
  first_day date;
  last_day date;
  opens timestamptz;
  closes timestamptz;
  cutoff timestamptz;
  rows jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('report') then return '{"kind":"limited"}'::jsonb; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return '{"kind":"unconfigured"}'::jsonb; end if;
  today:=(moment at time zone zone)::date;
  last_day:=coalesce(p_to,today);
  first_day:=coalesce(p_from,greatest(date '0002-01-01',last_day-29));
  if p_offset is null or p_offset not between 0 and 19980 or p_offset%20<>0
    or (p_trainer is not null and p_offset<>0)
    or not isfinite(first_day) or not isfinite(last_day)
    or first_day<date '0002-01-01' or last_day>least(today,date '9998-12-31')
    or first_day>last_day or last_day-first_day>365 then raise invalid_parameter_value; end if;
  opens:=first_day::timestamp at time zone zone;
  closes:=(last_day+1)::timestamp at time zone zone;
  cutoff:=least(moment,closes);

  with roster as materialized (
    select * from studio_private.trainer_roster(p_gym,p_trainer,false,p_offset,21)
  ), sessions as materialized (
    select s.id,s.trainer_id,s.capacity,s.ends_at-s.starts_at as duration,
      coalesce(s.cancelled_at<cutoff,false) as cancelled,
      (s.cancelled_at is null or s.cancelled_at>=cutoff) and s.ends_at<=cutoff as completed
    from public.class_sessions s join roster r on r.trainer_id=s.trainer_id
    where s.gym_id=p_gym and s.starts_at>=opens and s.starts_at<closes
  ), classes as (
    select trainer_id,count(*) as scheduled,count(*) filter(where completed) as completed,
      count(*) filter(where cancelled) as cancelled,
      round(extract(epoch from sum(duration))/60,2) as scheduled_minutes,
      coalesce(round(extract(epoch from sum(duration) filter(where completed))/60,2),0) as completed_minutes,
      coalesce(sum(capacity) filter(where completed),0) as capacity
    from sessions group by trainer_id
  ), bookings as (
    select s.trainer_id,count(*) as booked,
      count(*) filter(where s.completed and (b.cancelled_at is null or b.cancelled_at>=cutoff)) as held
    from sessions s join public.class_bookings b on b.gym_id=p_gym and b.session_id=s.id and b.booked_at<cutoff
    group by s.trainer_id
  ), workouts as (
    select t.author_id as trainer_id,count(*) filter(where w.assigned_at>=opens and w.assigned_at<cutoff) as issued,
      count(*) filter(where w.completed_at>=opens and w.completed_at<cutoff) as completed
    from roster r join public.workout_templates t on t.gym_id=p_gym and t.author_id=r.trainer_id
    join public.workout_assignments w on w.gym_id=p_gym and w.template_id=t.id
    where (w.assigned_at>=opens and w.assigned_at<cutoff) or (w.completed_at>=opens and w.completed_at<cutoff)
    group by t.author_id
  ), assignments as (
    select a.trainer_id,count(*) filter(where a.assigned_at>=opens) as started,
      count(*) filter(where a.ended_at>=opens and a.ended_at<cutoff) as ended,
      count(*) filter(where a.ended_at is null or a.ended_at>=cutoff) as at_close
    from public.trainer_assignments a join roster r on r.trainer_id=a.trainer_id
    where a.gym_id=p_gym and a.assigned_at<cutoff and (a.ended_at is null or a.ended_at>=opens)
    group by a.trainer_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'trainer_id',r.trainer_id,'trainer_name',r.trainer_name,'trainer_status',r.trainer_status,'current_members',r.member_count,
    'scheduled',coalesce(c.scheduled,0),'completed',coalesce(c.completed,0),'cancelled',coalesce(c.cancelled,0),
    'scheduled_minutes',coalesce(c.scheduled_minutes,0),'completed_minutes',coalesce(c.completed_minutes,0),
    'capacity',coalesce(c.capacity,0),'bookings',coalesce(b.booked,0),'held',coalesce(b.held,0),
    'workouts_issued',coalesce(w.issued,0),'workouts_completed',coalesce(w.completed,0),
    'assignments_started',coalesce(a.started,0),'assignments_ended',coalesce(a.ended,0),'assignments_at_close',coalesce(a.at_close,0)
  ) order by r.trainer_name nulls last,r.trainer_id),'[]') into rows
  from roster r left join classes c using(trainer_id) left join bookings b using(trainer_id)
  left join workouts w using(trainer_id) left join assignments a using(trainer_id);

  if p_trainer is not null and rows='[]'::jsonb then return '{"kind":"trainer_unavailable"}'::jsonb; end if;
  return jsonb_build_object('kind','ready','timezone',zone,'from',first_day,'to',last_day,'today',today,'rows',rows);
end
$$;

grant studio_report_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_report_reader;
alter function studio_private.trainer_workload_report(uuid,date,date,uuid,integer) owner to studio_report_reader;
revoke create on schema studio_private from studio_report_reader;
revoke studio_report_reader from current_user;

create function public.trainer_workload_report(p_gym uuid,p_from date,p_to date,p_trainer uuid,p_offset integer)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select studio_private.trainer_workload_report($1,$2,$3,$4,$5)
$$;
revoke all on function public.trainer_workload_report(uuid,date,date,uuid,integer),
  studio_private.trainer_workload_report(uuid,date,date,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.trainer_workload_report(uuid,date,date,uuid,integer),
  studio_private.trainer_workload_report(uuid,date,date,uuid,integer) to authenticated;
