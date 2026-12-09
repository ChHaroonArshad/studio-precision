create function studio_private.staff_class_calendar(p_gym uuid,p_view text,p_anchor date,p_trainer uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  is_admin boolean:=studio_private.has_active_gym_access(p_gym,'gym_admin');
  caller uuid:=studio_private.request_user_id();
  chosen_trainer uuid;
  zone text;
  anchor date;
  first_day date;
  next_day date;
  lower_bound timestamptz;
  upper_bound timestamptz;
  trainers jsonb:='[]'::jsonb;
  invalid_trainer boolean:=false;
begin
  if not is_admin and not studio_private.has_active_gym_access(p_gym,'trainer') then raise insufficient_privilege; end if;
  if p_view is null or p_view not in ('day','week','month') or p_anchor not between date '0002-01-01' and date '9998-12-31'
    then raise invalid_parameter_value; end if;
  if not is_admin and p_trainer is not null and p_trainer is distinct from caller then raise insufficient_privilege; end if;
  chosen_trainer:=case when is_admin then p_trainer else caller end;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  if zone is null then return jsonb_build_object('timezone',null,'sessions','[]'::jsonb); end if;
  anchor:=coalesce(p_anchor,(statement_timestamp() at time zone zone)::date);
  first_day:=case p_view when 'week' then date_trunc('week',anchor::timestamp)::date
    when 'month' then date_trunc('month',anchor::timestamp)::date else anchor end;
  next_day:=case p_view when 'week' then first_day+7
    when 'month' then (first_day+interval '1 month')::date else first_day+1 end;
  lower_bound:=first_day::timestamp at time zone zone;
  upper_bound:=next_day::timestamp at time zone zone;
  if is_admin then
    select coalesce(jsonb_agg(to_jsonb(s) order by s.name,s.id),'[]'::jsonb) into trainers
      from (select gm.user_id as id,coalesce(p.full_name,'Studio instructor') as name
            from public.gym_members gm left join public.profiles p on p.id=gm.user_id
            where gm.gym_id=p_gym and gm.role='trainer'
            order by (gm.user_id is not distinct from p_trainer) desc,name,id limit 201) s;
    invalid_trainer:=p_trainer is not null and not (trainers @> jsonb_build_array(jsonb_build_object('id',p_trainer)));
  end if;
  return jsonb_build_object('timezone',zone,'anchor',anchor,'first',first_day,'until',next_day,
    'trainers',trainers,'invalid_trainer',invalid_trainer,'sessions',coalesce((
      select jsonb_agg(to_jsonb(s) order by s.starts_at,s.id) from (
        select id,title,instructor,starts_at,ends_at,cancelled_at,(starts_at at time zone zone)::date as day
        from public.class_sessions where gym_id=p_gym and not invalid_trainer
          and (chosen_trainer is null or trainer_id=chosen_trainer)
          and starts_at>=lower_bound and starts_at<upper_bound order by starts_at,id limit 501
      ) s),'[]'::jsonb));
end $$;

grant studio_class_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_class_operator;
alter function studio_private.staff_class_calendar(uuid,text,date,uuid) owner to studio_class_operator;
revoke create on schema studio_private from studio_class_operator;
revoke studio_class_operator from current_user;

create function public.staff_class_calendar(p_gym uuid,p_view text,p_anchor date,p_trainer uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.staff_class_calendar($1,$2,$3,$4)
$$;
revoke all on function public.staff_class_calendar(uuid,text,date,uuid),
  studio_private.staff_class_calendar(uuid,text,date,uuid) from public,anon,authenticated,service_role;
grant execute on function public.staff_class_calendar(uuid,text,date,uuid),
  studio_private.staff_class_calendar(uuid,text,date,uuid) to authenticated;
