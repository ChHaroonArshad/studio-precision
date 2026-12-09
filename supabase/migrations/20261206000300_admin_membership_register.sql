grant select (plan_id,previous_id,duration_months) on public.membership_assignments to studio_payment_operator;
grant select (gym_id,id,name) on public.membership_plans to studio_payment_operator;
create policy membership_register_plans on public.membership_plans for select to studio_payment_operator
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create index membership_register_expiry on public.membership_assignments(gym_id,ends_before,id);

create function studio_private.admin_membership_register(p_gym uuid,p_filters jsonb,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  zone text; today date; chosen_plan uuid; from_date date; through_date date; options jsonb;
  needle text:=lower(coalesce(p_filters->>'search',''));
  status_filter text:=coalesce(p_filters->>'status','all');
  sort_order text:=coalesce(p_filters->>'sort','latest');
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if jsonb_typeof(p_filters) is distinct from 'object' or p_page is null or p_page not between 1 and 10000
    or length(needle)>200 or status_filter not in ('all','current','upcoming','expired')
    or sort_order not in ('latest','expiry') then raise invalid_parameter_value; end if;
  begin
    chosen_plan:=nullif(p_filters->>'plan','')::uuid;
    if coalesce(p_filters->>'from','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
      or coalesce(p_filters->>'to','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then raise invalid_parameter_value; end if;
    from_date:=nullif(p_filters->>'from','')::date;
    through_date:=nullif(p_filters->>'to','')::date;
  exception when data_exception then raise invalid_parameter_value; end;
  if from_date>through_date then raise invalid_parameter_value; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  today:=(statement_timestamp() at time zone zone)::date;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.name,q.id),'[]'::jsonb) into options from (
    select id,name from public.membership_plans where gym_id=p_gym order by (id is not distinct from chosen_plan) desc,name,id limit 201
  ) q;
  return jsonb_build_object(
    'timezone',zone,'today',today,'plans',options,
    'invalid_selection',chosen_plan is not null and not (options @> jsonb_build_array(jsonb_build_object('id',chosen_plan))),
    'rows',coalesce((
      with selected as materialized (
        select t.id,t.previous_id,t.plan_name,t.starts_on,t.ends_before,t.duration_months,
          t.price_minor::text as price_minor,t.currency,t.currency_minor_digits,
          jsonb_build_object('id',m.id,'full_name',m.full_name,'member_number',m.member_number) as member
        from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
        where t.gym_id=p_gym and today is not null
          and (chosen_plan is null or t.plan_id=chosen_plan)
          and (from_date is null or t.ends_before>=from_date) and (through_date is null or t.ends_before<=through_date)
          and (needle='' or strpos(lower(m.full_name),needle)>0 or strpos(lower(m.member_number),needle)>0)
          and case status_filter when 'current' then t.starts_on<=today and t.ends_before>today
            when 'upcoming' then t.starts_on>today when 'expired' then t.ends_before<=today else true end
        order by case when sort_order='expiry' then t.ends_before end, t.starts_on desc,t.id
        offset ((p_page-1)*20) limit 21
      ), balances as materialized (
        select * from studio_private.recognized_term_totals(p_gym,null,array(select id from selected))
      )
      select jsonb_agg(to_jsonb(s)||jsonb_build_object('balance',
        case when b.term_id is not null then jsonb_build_object('paid',b.paid::text,'outstanding',b.outstanding::text) end)
        order by case when sort_order='expiry' then s.ends_before end,s.starts_on desc,s.id)
      from selected s left join balances b on b.term_id=s.id
    ),'[]'::jsonb)
  );
end $$;

grant studio_payment_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_payment_operator;
alter function studio_private.admin_membership_register(uuid,jsonb,integer) owner to studio_payment_operator;
revoke create on schema studio_private from studio_payment_operator;
revoke studio_payment_operator from current_user;
create function public.admin_membership_register(p_gym uuid,p_filters jsonb,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select studio_private.admin_membership_register($1,$2,$3)
$$;
revoke all on function public.admin_membership_register(uuid,jsonb,integer),studio_private.admin_membership_register(uuid,jsonb,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_membership_register(uuid,jsonb,integer),studio_private.admin_membership_register(uuid,jsonb,integer)
  to authenticated;
