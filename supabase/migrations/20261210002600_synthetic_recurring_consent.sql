create table studio_private.synthetic_recurring_consents (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  term_id uuid not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  amount_minor bigint not null check (amount_minor>0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  digits smallint not null check (digits between 0 and 3),
  duration_months smallint not null check (duration_months between 1 and 60),
  terms_version text not null check (terms_version='simulation-v1'),
  accepted_at timestamptz not null default clock_timestamp(),
  withdrawn_at timestamptz check (withdrawn_at>=accepted_at),
  foreign key(gym_id,member_id,term_id) references public.membership_assignments(gym_id,member_id,id) on delete restrict
);
create unique index synthetic_recurring_one_current on studio_private.synthetic_recurring_consents(gym_id,member_id)
  where withdrawn_at is null;
create index synthetic_recurring_actor_history on studio_private.synthetic_recurring_consents(gym_id,member_id,actor_id,accepted_at desc,id);
alter table studio_private.synthetic_recurring_consents enable row level security;
revoke all on studio_private.synthetic_recurring_consents from public,anon,authenticated,service_role;
grant select,insert on studio_private.synthetic_recurring_consents to studio_online_operator;
grant update(withdrawn_at) on studio_private.synthetic_recurring_consents to studio_online_operator;
grant select(starts_on,duration_months,access_state) on public.membership_assignments to studio_online_operator;
create policy synthetic_recurring_self on studio_private.synthetic_recurring_consents to studio_online_operator
  using (actor_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'member')
    and exists(select from public.members m where (m.gym_id,m.id,m.user_id)=
      (synthetic_recurring_consents.gym_id,member_id,actor_id) and m.status='active'))
  with check (actor_id=studio_private.request_user_id() and studio_private.has_active_gym_access(gym_id,'member')
    and exists(select from public.members m where (m.gym_id,m.id,m.user_id)=
      (synthetic_recurring_consents.gym_id,member_id,actor_id) and m.status='active'));

create function studio_private.read_synthetic_recurring_consent(p_gym uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare target record; consent record; today date;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  select (statement_timestamp() at time zone s.timezone)::date into today from public.gym_settings s where s.gym_id=p_gym;
  select t.id,t.plan_name,t.price_minor,t.currency,t.currency_minor_digits,t.duration_months,t.ends_before into target
  from public.membership_assignments t join public.members m on (m.gym_id,m.id)=(t.gym_id,t.member_id)
  where t.gym_id=p_gym and m.user_id=studio_private.request_user_id() and m.status='active'
    and t.access_state='available' and t.starts_on<=today and t.ends_before>today;
  select c.id,c.term_id,c.amount_minor,c.currency,c.digits,c.duration_months,c.terms_version,c.accepted_at,c.withdrawn_at into consent
  from studio_private.synthetic_recurring_consents c where c.gym_id=p_gym
  order by (c.withdrawn_at is null) desc,c.accepted_at desc,c.id limit 1;
  return jsonb_build_object('term',case when target.id is not null then
    to_jsonb(target)||jsonb_build_object('price_minor',target.price_minor::text) end,
    'consent',case when consent.id is not null then
      to_jsonb(consent)||jsonb_build_object('amount_minor',consent.amount_minor::text) end);
end $$;

create function studio_private.save_synthetic_recurring_consent(p_gym uuid,p_term uuid,p_consent uuid,p_terms text) returns text
language plpgsql volatile security definer set search_path='' as $$
declare target record; member uuid; today date; actor uuid;
begin
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  if not studio_private.consume_operation_budget('billing_write') then return 'limited'; end if;
  if (p_term is null)=(p_consent is null) or
    (p_term is not null and p_terms is distinct from 'simulation-v1') or (p_consent is not null and p_terms is not null)
    then raise invalid_parameter_value; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,'member') then raise insufficient_privilege; end if;
  actor:=studio_private.request_user_id();
  select m.id into member from public.members m where m.gym_id=p_gym and m.user_id=actor and m.status='active';
  if member is null then return 'unavailable'; end if;
  if p_consent is not null then
    update studio_private.synthetic_recurring_consents c set withdrawn_at=clock_timestamp()
      where (c.gym_id,c.member_id,c.actor_id,c.id)=(p_gym,member,actor,p_consent) and c.withdrawn_at is null;
    if found then return 'withdrawn'; end if;
    return 'stale';
  end if;
  select (statement_timestamp() at time zone s.timezone)::date into today from public.gym_settings s where s.gym_id=p_gym;
  select t.price_minor,t.currency,t.currency_minor_digits,t.duration_months into target from public.membership_assignments t
    where (t.gym_id,t.member_id,t.id)=(p_gym,member,p_term)
      and t.access_state='available' and t.starts_on<=today and t.ends_before>today;
  if not found then return 'unavailable'; end if;
  if exists(select from studio_private.synthetic_recurring_consents c where c.gym_id=p_gym and c.member_id=member
    and c.withdrawn_at is null) then return 'already_active'; end if;
  insert into studio_private.synthetic_recurring_consents(gym_id,member_id,term_id,actor_id,amount_minor,currency,digits,duration_months,terms_version)
    values(p_gym,member,p_term,actor,target.price_minor,target.currency,target.currency_minor_digits,target.duration_months,p_terms)
    on conflict(gym_id,member_id) where withdrawn_at is null do nothing;
  if found then return 'accepted'; end if;
  return 'already_active';
end $$;

create function public.read_synthetic_recurring_consent(p_gym uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select studio_private.read_synthetic_recurring_consent($1) $$;
create function public.save_synthetic_recurring_consent(p_gym uuid,p_term uuid,p_consent uuid,p_terms text) returns text
language sql volatile security invoker set search_path='' as $$ select studio_private.save_synthetic_recurring_consent($1,$2,$3,$4) $$;
revoke all on function studio_private.read_synthetic_recurring_consent(uuid),studio_private.save_synthetic_recurring_consent(uuid,uuid,uuid,text),
  public.read_synthetic_recurring_consent(uuid),public.save_synthetic_recurring_consent(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function studio_private.read_synthetic_recurring_consent(uuid),studio_private.save_synthetic_recurring_consent(uuid,uuid,uuid,text),
  public.read_synthetic_recurring_consent(uuid),public.save_synthetic_recurring_consent(uuid,uuid,uuid,text) to authenticated;
grant studio_online_operator to current_user with inherit false,set true;
grant create on schema studio_private to studio_online_operator;
alter function studio_private.read_synthetic_recurring_consent(uuid) owner to studio_online_operator;
alter function studio_private.save_synthetic_recurring_consent(uuid,uuid,uuid,text) owner to studio_online_operator;
revoke create on schema studio_private from studio_online_operator;
revoke studio_online_operator from current_user;
