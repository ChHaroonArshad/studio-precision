-- A small, member-visible identity record. Platform identity and operational gym names stay separate.
create function studio_private.brand_channel(h text)
returns double precision language sql immutable strict set search_path='' as $$
  select case when v<=0.04045 then v/12.92 else power((v+0.055)/1.055,2.4) end
  from (select get_byte(decode(h,'hex'),0)/255.0::double precision v) channel
$$;

create function studio_private.valid_brand_color(color text)
returns boolean language plpgsql immutable strict set search_path='' as $$
begin
  if length(color)<>7 or color !~ '^#[0-9A-F]{6}$' then return false; end if;
  -- At least 4.5:1 against the darkest brand surface (#F3F0E8) and against white.
  return 0.2126*studio_private.brand_channel(substr(color,2,2))
    + 0.7152*studio_private.brand_channel(substr(color,4,2))
    + 0.0722*studio_private.brand_channel(substr(color,6,2)) <= 0.15;
end $$;

create table public.gym_branding (
  gym_id uuid primary key references public.gyms(id) on delete restrict,
  display_name text check (display_name is null or (length(display_name) between 2 and 72 and btrim(display_name)=display_name and display_name !~ '[[:cntrl:]<>]')),
  tagline text check (tagline is null or (length(tagline) between 1 and 120 and btrim(tagline)=tagline and tagline !~ '[[:cntrl:]<>]')),
  logo text check (logo in ('summit','stride','orbit')),
  primary_color text check (studio_private.valid_brand_color(primary_color)),
  accent_color text check (studio_private.valid_brand_color(accent_color)),
  contact_email text check (length(contact_email)<=120 and contact_email ~ '^[A-Za-z0-9_+.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  contact_phone text check (contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  revision integer not null check (revision>0)
);
create table studio_private.gym_branding_activity (
  gym_id uuid not null references public.gyms(id) on delete restrict,
  revision integer not null,
  actor_id uuid not null,
  action text not null check (action in ('save','reset')),
  occurred_at timestamptz not null default statement_timestamp(),
  primary key(gym_id,revision)
);

alter table public.gym_branding enable row level security;
alter table studio_private.gym_branding_activity enable row level security;
revoke all on public.gym_branding,studio_private.gym_branding_activity from public,anon,authenticated,service_role;
grant select(gym_id,display_name,tagline,logo,primary_color,accent_color,contact_email,contact_phone,revision)
  on public.gym_branding to authenticated;
create policy gym_branding_read on public.gym_branding for select to authenticated
  using (studio_private.has_active_gym_access(gym_id,null));

create role studio_gym_branding_writer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant studio_gym_branding_writer to current_user with inherit false,set true;
grant usage on schema public,studio_private to studio_gym_branding_writer;
grant studio_tenant_policy_reader to current_user with inherit true,set false;
grant execute on function studio_private.has_active_gym_access(uuid,text),studio_private.request_user_id() to studio_gym_branding_writer;
revoke studio_tenant_policy_reader from current_user;
revoke all on function studio_private.brand_channel(text),studio_private.valid_brand_color(text) from public,anon,authenticated,service_role;
grant execute on function studio_private.brand_channel(text),studio_private.valid_brand_color(text) to studio_gym_branding_writer;
grant select(gym_id,revision),insert(gym_id,display_name,tagline,logo,primary_color,accent_color,contact_email,contact_phone,revision),
  update(display_name,tagline,logo,primary_color,accent_color,contact_email,contact_phone,revision)
  on public.gym_branding to studio_gym_branding_writer;
grant insert(gym_id,revision,actor_id,action) on studio_private.gym_branding_activity to studio_gym_branding_writer;
grant select(gym_id),insert(gym_id),update(gym_id) on studio_private.trainer_assignment_fences to studio_gym_branding_writer;

create policy gym_branding_admin on public.gym_branding to studio_gym_branding_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy gym_branding_fence on studio_private.trainer_assignment_fences to studio_gym_branding_writer
  using (studio_private.has_active_gym_access(gym_id,'gym_admin'))
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin'));
create policy gym_branding_audit on studio_private.gym_branding_activity for insert to studio_gym_branding_writer
  with check (studio_private.has_active_gym_access(gym_id,'gym_admin') and actor_id=(select studio_private.request_user_id()));

create function studio_private.save_gym_branding(p_gym uuid,p_revision integer,p_reset boolean,p_brand jsonb)
returns integer language plpgsql volatile security definer set search_path='' as $$
declare previous integer; next_revision integer; brand jsonb;
begin
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  if p_revision is null or p_revision<0 or p_reset is null or jsonb_typeof(p_brand) is distinct from 'object'
    or octet_length(p_brand::text)>2048 or exists (
      select from jsonb_each(p_brand) f where f.key not in ('display_name','tagline','logo','primary_color','accent_color','contact_email','contact_phone')
        or jsonb_typeof(f.value) not in ('string','null')) then raise invalid_parameter_value; end if;
  insert into studio_private.trainer_assignment_fences(gym_id) values(p_gym) on conflict(gym_id) do update set gym_id=excluded.gym_id;
  if not studio_private.has_active_gym_access(p_gym,'gym_admin') then raise insufficient_privilege; end if;
  select revision into previous from public.gym_branding where gym_id=p_gym;
  if coalesce(previous,0)<>p_revision then return null; end if;
  next_revision:=p_revision+1;
  brand:=case when p_reset then '{}'::jsonb else p_brand end;
  if previous is null then
    insert into public.gym_branding(gym_id,display_name,tagline,logo,primary_color,accent_color,contact_email,contact_phone,revision)
      values(p_gym,brand->>'display_name',brand->>'tagline',brand->>'logo',brand->>'primary_color',brand->>'accent_color',brand->>'contact_email',brand->>'contact_phone',next_revision);
  else
    update public.gym_branding set display_name=brand->>'display_name',tagline=brand->>'tagline',logo=brand->>'logo',
      primary_color=brand->>'primary_color',accent_color=brand->>'accent_color',contact_email=brand->>'contact_email',
      contact_phone=brand->>'contact_phone',revision=next_revision where gym_id=p_gym and revision=previous;
    if not found then raise insufficient_privilege; end if;
  end if;
  insert into studio_private.gym_branding_activity(gym_id,revision,actor_id,action)
    values(p_gym,next_revision,studio_private.request_user_id(),case when p_reset then 'reset' else 'save' end);
  return next_revision;
end $$;

grant create on schema studio_private to studio_gym_branding_writer;
revoke all on function studio_private.save_gym_branding(uuid,integer,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function studio_private.save_gym_branding(uuid,integer,boolean,jsonb) to authenticated;
alter function studio_private.save_gym_branding(uuid,integer,boolean,jsonb) owner to studio_gym_branding_writer;
revoke create on schema studio_private from studio_gym_branding_writer;
revoke studio_gym_branding_writer from current_user;

create function public.save_gym_branding(p_gym uuid,p_revision integer,p_reset boolean,p_brand jsonb)
returns integer language sql volatile security invoker set search_path='' as $$
  select studio_private.save_gym_branding($1,$2,$3,$4)
$$;
revoke all on function public.save_gym_branding(uuid,integer,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_gym_branding(uuid,integer,boolean,jsonb) to authenticated;
