-- Serving estimates are frozen in plan versions and diary revisions.
create table studio_private.nutrition_foods (
  gym_id uuid not null references public.gyms(id),
  id uuid not null default gen_random_uuid(),
  name text not null check(length(btrim(name)) between 1 and 100),
  category text not null check(category in ('produce','grains','protein','dairy','prepared','drinks','other')),
  serving numeric not null check(serving>0 and serving<=10000 and scale(serving)<=3),
  unit text not null check(unit in ('g','ml','piece','cup','serving')),
  nutrients jsonb not null,
  source text not null check(length(btrim(source)) between 1 and 300),
  archived boolean not null default false,
  primary key(gym_id,id)
);
create unique index nutrition_food_name on studio_private.nutrition_foods(gym_id,lower(name),serving,unit);

create table studio_private.nutrition_plans (
  gym_id uuid not null,
  id uuid not null default gen_random_uuid(),
  author uuid not null,
  primary key(gym_id,id),
  foreign key(gym_id,author) references public.gym_members(gym_id,user_id)
);

create table studio_private.nutrition_versions (
  gym_id uuid not null,
  plan_id uuid not null,
  version integer not null check(version between 1 and 10000),
  name text not null check(length(btrim(name)) between 1 and 100),
  days smallint not null check(days between 1 and 7),
  items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 56),
  created_at timestamptz not null default clock_timestamp(),
  published_at timestamptz,
  primary key(gym_id,plan_id,version),
  foreign key(gym_id,plan_id) references studio_private.nutrition_plans(gym_id,id)
);

create table studio_private.nutrition_assignments (
  gym_id uuid not null,
  id uuid not null default gen_random_uuid(),
  member_id uuid not null,
  plan_id uuid not null,
  version integer not null,
  starts_on date not null,
  assigned_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,id),
  unique(gym_id,member_id,starts_on),
  foreign key(gym_id,member_id) references public.members(gym_id,id),
  foreign key(gym_id,plan_id,version) references studio_private.nutrition_versions(gym_id,plan_id,version),
  foreign key(gym_id,assigned_by) references public.gym_members(gym_id,user_id)
);

create table studio_private.nutrition_diary (
  gym_id uuid not null,
  member_id uuid not null,
  id uuid not null default gen_random_uuid(),
  day date not null,
  meal text not null check(meal in ('breakfast','lunch','dinner','snack','water')),
  food_id uuid,
  food jsonb,
  primary key(gym_id,id),
  check((meal='water' and food_id is null and food is null)
    or (meal<>'water' and food_id is not null and food is not null)),
  foreign key(gym_id,member_id) references public.members(gym_id,id),
  foreign key(gym_id,food_id) references studio_private.nutrition_foods(gym_id,id)
);
create index nutrition_diary_day on studio_private.nutrition_diary(gym_id,member_id,day desc,id);

create table studio_private.nutrition_diary_revisions (
  gym_id uuid not null,
  entry_id uuid not null,
  version integer not null check(version between 1 and 10000),
  portion numeric not null check(portion>0 and portion<=10000 and scale(portion)<=3),
  voided boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,entry_id,version),
  foreign key(gym_id,entry_id) references studio_private.nutrition_diary(gym_id,id)
);

create table studio_private.nutrition_guidance (
  gym_id uuid not null,
  member_id uuid not null,
  id uuid not null default gen_random_uuid(),
  author uuid not null,
  day date not null,
  note text not null check(length(btrim(note)) between 1 and 800),
  created_at timestamptz not null default clock_timestamp(),
  primary key(gym_id,id),
  foreign key(gym_id,member_id) references public.members(gym_id,id),
  foreign key(gym_id,author) references public.gym_members(gym_id,user_id)
);
create index nutrition_guidance_day on studio_private.nutrition_guidance(gym_id,member_id,day,created_at desc);

create table studio_private.nutrition_requests (
  gym_id uuid not null,
  actor uuid not null,
  id uuid not null,
  fingerprint text not null,
  primary key(gym_id,actor,id),
  foreign key(gym_id,actor) references public.gym_members(gym_id,user_id)
);

create role studio_nutrition_operator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_nutrition_operator to current_user with inherit false,set true;
grant usage on schema studio_private,public to studio_nutrition_operator;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.request_user_id(),studio_private.has_active_gym_access(uuid,text) to studio_nutrition_operator;
revoke studio_tenant_policy_reader from current_user;

do $$
declare relation text;
begin
  foreach relation in array array['nutrition_foods','nutrition_plans','nutrition_versions','nutrition_assignments',
    'nutrition_diary','nutrition_diary_revisions','nutrition_guidance','nutrition_requests'] loop
    execute format('alter table studio_private.%I enable row level security',relation);
    execute format('revoke all on studio_private.%I from public,anon,authenticated,service_role',relation);
    execute format('create policy nutrition_operator on studio_private.%I for all to studio_nutrition_operator using (true) with check (true)',relation);
    execute format('grant select,insert on studio_private.%I to studio_nutrition_operator',relation);
  end loop;
end $$;
grant update(archived) on studio_private.nutrition_foods to studio_nutrition_operator;
grant update(published_at) on studio_private.nutrition_versions to studio_nutrition_operator;
grant select(gym_id,id,user_id,status,full_name,member_number) on public.members to studio_nutrition_operator;
grant select(gym_id,member_id,trainer_id,ended_at) on public.trainer_assignments to studio_nutrition_operator;
grant select(gym_id,timezone) on public.gym_settings to studio_nutrition_operator;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_nutrition_operator;
create policy nutrition_active_member on public.members for select to studio_nutrition_operator
  using (studio_private.has_active_gym_access(gym_id));
create policy nutrition_active_assignment on public.trainer_assignments for select to studio_nutrition_operator
  using (studio_private.has_active_gym_access(gym_id,'trainer') and trainer_id=studio_private.request_user_id() and ended_at is null);
create policy nutrition_read_zone on public.gym_settings for select to studio_nutrition_operator
  using (studio_private.has_active_gym_access(gym_id));
create policy nutrition_fence on studio_private.trainer_assignment_fences to studio_nutrition_operator
  using (studio_private.has_active_gym_access(gym_id)) with check (studio_private.has_active_gym_access(gym_id));

create function studio_private.nutrition_member(p_gym uuid,p_role text,p_member uuid,p_actor uuid)
returns uuid language sql stable set search_path='' as $$
  select m.id from public.members m where m.gym_id=p_gym and m.status='active'
    and case p_role
      when 'member' then m.user_id=p_actor
      when 'trainer' then m.id=p_member and exists(select from public.trainer_assignments t
        where (t.gym_id,t.member_id,t.trainer_id)=(p_gym,m.id,p_actor) and t.ended_at is null)
      when 'gym_admin' then m.id=p_member
      else false end
  order by m.id limit 1
$$;

create function studio_private.nutrition_decimal(p_value text,p_limit numeric)
returns numeric language plpgsql immutable set search_path='' as $$
declare amount numeric;
begin
  if p_value is null or p_value !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$' then raise invalid_parameter_value; end if;
  amount:=p_value::numeric;
  if amount>p_limit then raise invalid_parameter_value; end if;
  return amount;
end $$;

create function studio_private.nutrition_estimate(p_body jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object(
    'kcal',studio_private.nutrition_decimal(p_body->>'kcal',10000)::text,
    'protein',studio_private.nutrition_decimal(p_body->>'protein',1000)::text,
    'carbs',studio_private.nutrition_decimal(p_body->>'carbs',1000)::text,
    'fat',studio_private.nutrition_decimal(p_body->>'fat',1000)::text,
    'fiber',case when nullif(p_body->>'fiber','') is not null then studio_private.nutrition_decimal(p_body->>'fiber',1000)::text end)
$$;

create function studio_private.nutrition_food_snapshot(p_gym uuid,p_food uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',id,'name',name,'serving',serving::text,'unit',unit,'nutrients',nutrients,'source',source)
    from studio_private.nutrition_foods where gym_id=p_gym and id=p_food and not archived
$$;

create function studio_private.nutrition_items(p_gym uuid,p_days integer,p_items jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare item jsonb; result jsonb:='[]'; food jsonb; substitute jsonb; day_index integer; units numeric; meal text;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 56
    or p_days is null or p_days not between 1 and 7 then raise invalid_parameter_value; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    day_index:=(item->>'day')::integer;
    units:=studio_private.nutrition_decimal(item->>'portion',100);
    meal:=item->>'meal';
    if day_index is null or day_index not between 1 and p_days or units<=0 or meal is null or meal not in ('breakfast','lunch','dinner','snack')
      or length(coalesce(item->>'notes',''))>400 then raise invalid_parameter_value; end if;
    food:=studio_private.nutrition_food_snapshot(p_gym,(item->>'food_id')::uuid);
    if food is null then raise invalid_parameter_value; end if;
    substitute:=null;
    if nullif(item->>'substitute_id','') is not null then
      substitute:=studio_private.nutrition_food_snapshot(p_gym,(item->>'substitute_id')::uuid);
      if substitute is null then raise invalid_parameter_value; end if;
    end if;
    result:=result||jsonb_build_array(jsonb_build_object('day',day_index,'meal',meal,'portion',units::text,
      'food',food,'substitute',substitute,'notes',coalesce(item->>'notes','')));
  end loop;
  return result;
end $$;

create function studio_private.nutrition_totals(p_items jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object(
    'kcal',coalesce(sum((i->>'portion')::numeric*(i#>>'{food,nutrients,kcal}')::numeric),0)::text,
    'protein',coalesce(sum((i->>'portion')::numeric*(i#>>'{food,nutrients,protein}')::numeric),0)::text,
    'carbs',coalesce(sum((i->>'portion')::numeric*(i#>>'{food,nutrients,carbs}')::numeric),0)::text,
    'fat',coalesce(sum((i->>'portion')::numeric*(i#>>'{food,nutrients,fat}')::numeric),0)::text,
    'fiber',case when count(*) filter (where i->>'meal'<>'water' and i#>>'{food,nutrients,fiber}' is null)=0
      then coalesce(sum((i->>'portion')::numeric*(i#>>'{food,nutrients,fiber}')::numeric),0)::text end,
    'water',coalesce(sum((i->>'portion')::numeric) filter(where i->>'meal'='water'),0)::text)
    from jsonb_array_elements(p_items) i
$$;

create function studio_private.nutrition_board(
  p_gym uuid,p_role text,p_view text,p_query text,p_archived boolean,p_offset integer,p_plan uuid,p_version integer,p_member uuid,p_day date
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=studio_private.request_user_id(); customer uuid; zone text; current_day date; chosen_day date;
  rows jsonb; detail jsonb; recent jsonb; history jsonb; roster jsonb; plan_today jsonb; journal jsonb;
begin
  if p_role is null or not studio_private.has_active_gym_access(p_gym,p_role) then raise insufficient_privilege; end if;
  if p_offset is null or p_offset not between 0 and 2400 or length(coalesce(p_query,''))>100 then raise invalid_parameter_value; end if;
  select timezone into zone from public.gym_settings where gym_id=p_gym;
  current_day:=(now() at time zone coalesce(zone,'UTC'))::date;
  chosen_day:=coalesce(p_day,current_day);
  if not isfinite(chosen_day) or chosen_day<date '1900-01-01' or chosen_day>date '9999-12-31' then raise invalid_parameter_value; end if;

  if p_view='foods' or p_view='plans' or p_view='diary' then
    select coalesce(jsonb_agg(to_jsonb(f) order by lower(f.name),f.id),'[]') into rows
    from (
      select id,name,category,serving::text,unit,nutrients,source,archived from studio_private.nutrition_foods
      where gym_id=p_gym and archived=(p_view='foods' and p_role<>'member' and coalesce(p_archived,false))
        and (coalesce(p_query,'')='' or strpos(lower(name||' '||category),lower(p_query))>0)
      order by lower(name),id offset (case when p_view='foods' then p_offset else 0 end)
        limit (case when p_view='foods' then 13 else 150 end)
    ) f;
  end if;

  if p_view='foods' then
    return jsonb_build_object('foods',rows);
  elsif p_view='plans' and p_role in ('gym_admin','trainer') then
    select coalesce(jsonb_agg(to_jsonb(l) order by lower(l.name),l.id),'[]') into history from (
      select p.id,v.name,v.version,v.published_at
      from studio_private.nutrition_plans p
      cross join lateral (select name,version,published_at from studio_private.nutrition_versions v
        where (v.gym_id,v.plan_id)=(p.gym_id,p.id) order by version desc limit 1) v
      where p.gym_id=p_gym and (p_role='gym_admin' or p.author=actor)
      order by lower(v.name),p.id offset p_offset limit 13
    ) l;
    if p_plan is not null then
      select jsonb_build_object('id',p.id,'latest',latest.version,
        'versions',(select jsonb_agg(to_jsonb(r) order by r.version desc) from (
          select v.version,v.name,v.published_at from studio_private.nutrition_versions v
          where (v.gym_id,v.plan_id)=(p.gym_id,p.id) order by v.version desc limit 50) r),
        'selected',to_jsonb(s)-'gym_id'-'plan_id','assignments',coalesce((select jsonb_agg(to_jsonb(l) order by l.starts_on desc) from (
          select a.id,a.version,a.starts_on,m.full_name from studio_private.nutrition_assignments a
          join public.members m on (m.gym_id,m.id)=(a.gym_id,a.member_id)
          where (a.gym_id,a.plan_id)=(p.gym_id,p.id) and studio_private.nutrition_member(p_gym,p_role,a.member_id,actor)=a.member_id
          order by a.starts_on desc,a.id limit 20) l),'[]'))
      into detail from studio_private.nutrition_plans p
      cross join lateral (select max(version) version from studio_private.nutrition_versions v where (v.gym_id,v.plan_id)=(p.gym_id,p.id)) latest
      join studio_private.nutrition_versions s on (s.gym_id,s.plan_id,s.version)=(p.gym_id,p.id,coalesce(p_version,latest.version))
      where (p.gym_id,p.id)=(p_gym,p_plan) and (p_role='gym_admin' or p.author=actor);
    end if;
    select coalesce(jsonb_agg(to_jsonb(m) order by lower(m.full_name),m.id),'[]') into roster from (
      select id,full_name,member_number from public.members m where gym_id=p_gym and status='active'
      and studio_private.nutrition_member(p_gym,p_role,m.id,actor)=m.id order by lower(full_name),id limit 150
    ) m;
    return jsonb_build_object('foods',rows,'plans',history,'plan',detail,'members',roster,'today',current_day);
  elsif p_view='diary' and p_role in ('member','trainer') then
    if p_role='trainer' then
      select coalesce(jsonb_agg(to_jsonb(m) order by lower(m.full_name),m.id),'[]') into roster from (
        select id,full_name,member_number from public.members m where gym_id=p_gym and status='active'
        and studio_private.nutrition_member(p_gym,p_role,m.id,actor)=m.id order by lower(full_name),id limit 150
      ) m;
    end if;
    customer:=studio_private.nutrition_member(p_gym,p_role,p_member,actor);
    if customer is null then
      return jsonb_build_object('member',null,'members',coalesce(roster,'[]'),'foods','[]'::jsonb,'day',chosen_day,'today',current_day);
    end if;
    select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at,e.id),'[]') into journal from (
      select d.id,d.meal,d.food,r.portion::text,r.version,r.created_at
      from studio_private.nutrition_diary d cross join lateral (
        select version,portion,voided,created_at from studio_private.nutrition_diary_revisions r
        where (r.gym_id,r.entry_id)=(d.gym_id,d.id) order by r.version desc limit 1
      ) r where (d.gym_id,d.member_id,d.day)=(p_gym,customer,chosen_day) and not r.voided
    ) e;
    select coalesce(jsonb_agg(to_jsonb(f) order by f.day desc,f.id),'[]') into recent from (
      select d.food_id as id,max(d.day) as day,f.name,f.serving::text,f.unit
      from studio_private.nutrition_diary d
      join studio_private.nutrition_foods f on (f.gym_id,f.id)=(d.gym_id,d.food_id) and not f.archived
      cross join lateral (select voided from studio_private.nutrition_diary_revisions r
        where (r.gym_id,r.entry_id)=(d.gym_id,d.id) order by version desc limit 1) r
      where (d.gym_id,d.member_id)=(p_gym,customer) and not r.voided
      group by d.food_id,f.name,f.serving,f.unit order by max(d.day) desc,d.food_id limit 8
    ) f;
    select coalesce(jsonb_agg(to_jsonb(l) order by l.starts_on desc),'[]') into history from (
      select a.id,a.plan_id,a.version,a.starts_on,v.name
      from studio_private.nutrition_assignments a join studio_private.nutrition_versions v using(gym_id,plan_id,version)
      where (a.gym_id,a.member_id)=(p_gym,customer) order by a.starts_on desc offset p_offset limit 13
    ) l;
    select jsonb_build_object('name',v.name,'version',v.version,'items',coalesce((
      select jsonb_agg(i) from jsonb_array_elements(v.items) i where (i->>'day')::int=1+(chosen_day-a.starts_on)%v.days
    ),'[]'),'starts_on',a.starts_on)
    into plan_today from studio_private.nutrition_assignments a join studio_private.nutrition_versions v using(gym_id,plan_id,version)
    where (a.gym_id,a.member_id)=(p_gym,customer) and a.starts_on<=chosen_day order by a.starts_on desc limit 1;
    return jsonb_build_object('member',customer,'members',coalesce(roster,'[]'),'foods',case when p_role='member' then rows else '[]' end,
      'day',chosen_day,'today',current_day,'items',journal,'totals',studio_private.nutrition_totals(journal),'recent',recent,
      'assignments',history,'meal_plan',plan_today,'guidance',coalesce((
        select jsonb_agg(to_jsonb(l) order by l.created_at desc,l.id) from (
          select id,note,created_at from studio_private.nutrition_guidance where (gym_id,member_id,day)=(p_gym,customer,chosen_day)
          order by created_at desc,id limit 20
        ) l
      ),'[]'));
  end if;
  raise insufficient_privilege;
end $$;

create function studio_private.nutrition_write(p_gym uuid,p_role text,p_request uuid,p_kind text,p jsonb)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare caller uuid:=studio_private.request_user_id(); digest text; resource uuid; customer uuid; day_input date; gym_today date;
  stored_version integer; expected integer; items jsonb; portion numeric; serving_food jsonb; selected_meal text;
begin
  if p_role is null or not studio_private.has_active_gym_access(p_gym,p_role) then raise insufficient_privilege; end if;
  if p_request is null or p_kind is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>32768
    then raise invalid_parameter_value; end if;
  if (p_kind in ('food','plan','publish','assign') and p_role not in ('gym_admin','trainer'))
    or (p_kind='archive' and p_role<>'gym_admin')
    or (p_kind in ('log','correct') and p_role<>'member')
    or (p_kind='guidance' and p_role<>'trainer') then raise insufficient_privilege; end if;

  -- Use the same fence as trainer reassignment. Recheck the scope after the lock.
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym)
    on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,p_role) then raise insufficient_privilege; end if;
  if p_kind in ('assign','log','correct','guidance') then
    customer:=studio_private.nutrition_member(p_gym,p_role,(p->>'member_id')::uuid,caller);
    if customer is null then raise insufficient_privilege; end if;
  end if;
  digest:=encode(sha256(convert_to(p_kind||p::text,'UTF8')),'hex');
  insert into studio_private.nutrition_requests(gym_id,actor,id,fingerprint) values(p_gym,caller,p_request,digest)
    on conflict on constraint nutrition_requests_pkey do nothing;
  if not found then
    return exists(select from studio_private.nutrition_requests r where (r.gym_id,r.actor,r.id,r.fingerprint)=(p_gym,caller,p_request,digest));
  end if;

  resource:=(p->>'id')::uuid;
  expected:=(p->>'version')::integer;
  select (now() at time zone coalesce((select timezone from public.gym_settings where gym_id=p_gym),'UTC'))::date into gym_today;
  day_input:=(p->>'day')::date;
  case p_kind
    when 'food' then
      insert into studio_private.nutrition_foods(gym_id,name,category,serving,unit,nutrients,source)
        values(p_gym,btrim(p->>'name'),p->>'category',studio_private.nutrition_decimal(p->>'serving',10000),
          p->>'unit',studio_private.nutrition_estimate(p),btrim(p->>'source'));
    when 'archive' then
      if jsonb_typeof(p->'archived') is distinct from 'boolean' then raise invalid_parameter_value; end if;
      update studio_private.nutrition_foods set archived=(p->>'archived')::boolean where (gym_id,id)=(p_gym,resource);
      if not found then raise insufficient_privilege; end if;
    when 'plan' then
      items:=studio_private.nutrition_items(p_gym,(p->>'days')::int,p->'items');
      if resource is null then
        insert into studio_private.nutrition_plans(gym_id,author) values(p_gym,caller) returning id into resource;
        stored_version:=0;
      else
        if not exists(select from studio_private.nutrition_plans r where (r.gym_id,r.id)=(p_gym,resource) and (p_role='gym_admin' or r.author=caller))
          then raise insufficient_privilege; end if;
        select max(version) into stored_version from studio_private.nutrition_versions where (gym_id,plan_id)=(p_gym,resource);
      end if;
      if expected is distinct from stored_version then raise serialization_failure; end if;
      insert into studio_private.nutrition_versions(gym_id,plan_id,version,name,days,items)
        values(p_gym,resource,stored_version+1,btrim(p->>'name'),(p->>'days')::smallint,items);
    when 'publish' then
      update studio_private.nutrition_versions v set published_at=clock_timestamp()
      where (v.gym_id,v.plan_id,v.version)=(p_gym,resource,expected) and v.published_at is null
        and not exists(select from studio_private.nutrition_versions n where (n.gym_id,n.plan_id)=(p_gym,resource) and n.version>expected)
        and exists(select from studio_private.nutrition_plans r where (r.gym_id,r.id)=(p_gym,resource) and (p_role='gym_admin' or r.author=caller));
      if not found then raise insufficient_privilege; end if;
    when 'assign' then
      if day_input is null or day_input not between gym_today and gym_today+365 then raise invalid_parameter_value; end if;
      if not exists(select from studio_private.nutrition_versions v join studio_private.nutrition_plans r on (r.gym_id,r.id)=(v.gym_id,v.plan_id)
        where (v.gym_id,v.plan_id,v.version)=(p_gym,resource,expected) and v.published_at is not null and (p_role='gym_admin' or r.author=caller))
        then raise insufficient_privilege; end if;
      insert into studio_private.nutrition_assignments(gym_id,member_id,plan_id,version,starts_on,assigned_by)
        values(p_gym,customer,resource,expected,day_input,caller);
    when 'log' then
      if day_input is null or day_input not between gym_today-365 and gym_today then raise invalid_parameter_value; end if;
      selected_meal:=p->>'meal';
      portion:=studio_private.nutrition_decimal(p->>'portion',case when selected_meal='water' then 10000 else 100 end);
      if portion<=0 then raise invalid_parameter_value; end if;
      if selected_meal='water' then
        resource:=null;
      else
        serving_food:=studio_private.nutrition_food_snapshot(p_gym,resource);
        if serving_food is null then raise invalid_parameter_value; end if;
      end if;
      if (select count(*) from studio_private.nutrition_diary where (gym_id,member_id,day)=(p_gym,customer,day_input))>=100
        then raise check_violation; end if;
      insert into studio_private.nutrition_diary(gym_id,member_id,day,meal,food_id,food)
        values(p_gym,customer,day_input,selected_meal,resource,serving_food) returning id into resource;
      insert into studio_private.nutrition_diary_revisions(gym_id,entry_id,version,portion) values(p_gym,resource,1,portion);
    when 'correct' then
      select meal into selected_meal from studio_private.nutrition_diary where (gym_id,member_id,id)=(p_gym,customer,resource);
      if not found then raise insufficient_privilege; end if;
      select version into stored_version from studio_private.nutrition_diary_revisions
      where (gym_id,entry_id)=(p_gym,resource) order by version desc limit 1;
      if expected is distinct from stored_version then raise serialization_failure; end if;
      portion:=studio_private.nutrition_decimal(p->>'portion',case when selected_meal='water' then 10000 else 100 end);
      if portion<=0 or jsonb_typeof(p->'voided') is distinct from 'boolean' then raise invalid_parameter_value; end if;
      insert into studio_private.nutrition_diary_revisions(gym_id,entry_id,version,portion,voided)
        values(p_gym,resource,stored_version+1,portion,(p->>'voided')::boolean);
    when 'guidance' then
      if day_input is null or day_input not between gym_today-365 and gym_today then raise invalid_parameter_value; end if;
      insert into studio_private.nutrition_guidance(gym_id,member_id,author,day,note)
        values(p_gym,customer,caller,day_input,btrim(p->>'note'));
    else raise invalid_parameter_value;
  end case;
  return true;
end $$;

grant create on schema studio_private to studio_nutrition_operator;
do $$
declare routine record;
begin
  for routine in select p.proname,p.oid::regprocedure::text signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='studio_private' and p.proname like 'nutrition\_%' escape '\'
  loop
    execute 'revoke all on function '||routine.signature||' from public,anon,authenticated,service_role';
    if routine.proname in ('nutrition_board','nutrition_write') then
      execute 'grant execute on function '||routine.signature||' to authenticated';
    end if;
    execute 'alter function '||routine.signature||' owner to studio_nutrition_operator';
  end loop;
end $$;
revoke create on schema studio_private from studio_nutrition_operator;
revoke studio_nutrition_operator from current_user;

create function public.nutrition_board(
  p_gym uuid,p_role text,p_view text,p_query text,p_archived boolean,p_offset integer,p_plan uuid,p_version integer,p_member uuid,p_day date
) returns jsonb language sql stable set search_path='' as $$
  select studio_private.nutrition_board($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
$$;
create function public.nutrition_write(p_gym uuid,p_role text,p_request uuid,p_kind text,p jsonb)
returns boolean language sql volatile set search_path='' as $$
  select studio_private.nutrition_write($1,$2,$3,$4,$5)
$$;
revoke all on function public.nutrition_board(uuid,text,text,text,boolean,integer,uuid,integer,uuid,date),
  public.nutrition_write(uuid,text,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.nutrition_board(uuid,text,text,text,boolean,integer,uuid,integer,uuid,date),
  public.nutrition_write(uuid,text,uuid,text,jsonb) to authenticated;
