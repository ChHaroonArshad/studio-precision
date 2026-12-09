grant select (updated_at) on public.members to studio_member_directory_reader;
grant select (created_at,previous_id,plan_name) on public.membership_assignments to studio_member_directory_reader;
grant select (id,assigned_at) on public.trainer_assignments to studio_member_directory_reader;
grant select (gym_id,member_id,attendance_date,checked_in_at) on public.attendance to studio_member_directory_reader;
grant select (gym_id,member_id,id,recorded_at,reversal_of) on public.payment_entries to studio_member_directory_reader;
grant select (gym_id,member_id,id,template_id,title,prescription,assigned_at,scheduled_on,timezone,ended_at,completed_at)
  on public.workout_assignments to studio_member_directory_reader;
grant select (gym_id,id,author_id) on public.workout_templates to studio_member_directory_reader;

create policy member_operations_attendance on public.attendance for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_operations_payments on public.payment_entries for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_operations_workouts on public.workout_assignments for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy member_operations_templates on public.workout_templates for select to studio_member_directory_reader
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));

create index member_operations_visit_history on public.attendance(gym_id,member_id,checked_in_at desc);
create index member_operations_payment_history on public.payment_entries(gym_id,member_id,recorded_at desc,id);

create function studio_private.admin_member_operations(p_gym uuid,p_member uuid,p_view text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare skip integer;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 or p_view is null or p_view not in ('workouts','activity')
    then raise invalid_parameter_value; end if;
  if not exists(select from public.members where gym_id=p_gym and id=p_member) then return null; end if;
  skip:=(p_page-1)*12;
  if p_view='workouts' then
    return coalesce((select jsonb_agg(to_jsonb(w) order by w.scheduled_on desc,w.id) from (
      select a.id,a.title,a.assigned_at,a.scheduled_on,a.timezone,a.ended_at,a.completed_at,
        jsonb_array_length(a.prescription) as exercises,p.full_name as template_trainer
      from public.workout_assignments a
      join public.workout_templates t on (t.gym_id,t.id)=(a.gym_id,a.template_id)
      left join public.gym_members gm on (gm.gym_id,gm.user_id)=(t.gym_id,t.author_id) and gm.role='trainer'
      left join public.profiles p on p.id=gm.user_id
      where a.gym_id=p_gym and a.member_id=p_member
      order by a.scheduled_on desc,a.id offset skip limit 13
    ) w),'[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.occurred_at desc,q.kind,q.key) from (
    select * from (
      select 'member_created'::text as kind,id::text as key,created_at as occurred_at,
        null::uuid as record_id,null::text as label from public.members where gym_id=p_gym and id=p_member
      union all
      select 'member_updated',id::text,updated_at,null,null from public.members
        where gym_id=p_gym and id=p_member and updated_at>created_at
      union all
      select case when previous_id is null then 'membership_assigned' else 'membership_renewed' end,
        id::text,created_at,id,plan_name from public.membership_assignments where gym_id=p_gym and member_id=p_member
      union all
      select 'member_checked_in',attendance_date::text,checked_in_at,null,null from public.attendance
        where gym_id=p_gym and member_id=p_member
      union all
      select case when reversal_of is null then 'payment_recorded' else 'payment_reversed' end,id::text,recorded_at,id,null
        from public.payment_entries where gym_id=p_gym and member_id=p_member
      union all
      select case when e.ended then 'trainer_removed' else 'trainer_assigned' end,a.id::text,e.occurred_at,null,p.full_name
        from public.trainer_assignments a left join public.profiles p on p.id=a.trainer_id
        cross join lateral (values (a.assigned_at,false),(a.ended_at,true)) e(occurred_at,ended)
        where a.gym_id=p_gym and a.member_id=p_member and e.occurred_at is not null
      union all
      select case when e.completed then 'workout_completed' else 'workout_assigned' end,a.id::text,e.occurred_at,a.id,a.title
        from public.workout_assignments a
        cross join lateral (values (a.assigned_at,false),(a.completed_at,true)) e(occurred_at,completed)
        where a.gym_id=p_gym and a.member_id=p_member and e.occurred_at is not null
    ) events order by occurred_at desc,kind,key offset skip limit 13
  ) q),'[]'::jsonb);
end $$;

grant studio_member_directory_reader to current_user with inherit false,set true;
grant create on schema studio_private to studio_member_directory_reader;
alter function studio_private.admin_member_operations(uuid,uuid,text,integer) owner to studio_member_directory_reader;
revoke create on schema studio_private from studio_member_directory_reader;
revoke studio_member_directory_reader from current_user;

create function public.admin_member_operations(p_gym uuid,p_member uuid,p_view text,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.admin_member_operations($1,$2,$3,$4)
$$;
revoke all on function public.admin_member_operations(uuid,uuid,text,integer),
  studio_private.admin_member_operations(uuid,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_member_operations(uuid,uuid,text,integer),
  studio_private.admin_member_operations(uuid,uuid,text,integer) to authenticated;
