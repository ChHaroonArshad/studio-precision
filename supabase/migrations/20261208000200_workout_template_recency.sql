-- Leave existing templates undated until their next actual edit.
alter table public.workout_templates add column updated_at timestamptz;
alter table public.workout_templates alter column updated_at set default statement_timestamp();

create function studio_private.touch_workout_template() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.revision is distinct from old.revision then
    new.updated_at := statement_timestamp();
  end if;
  return new;
end
$$;
revoke all on function studio_private.touch_workout_template() from public,anon,authenticated,service_role;
create trigger workout_template_recency before update on public.workout_templates
for each row execute function studio_private.touch_workout_template();

-- Existing SELECT RLS still applies. Clients cannot write the timestamp.
grant select (updated_at) on public.workout_templates to authenticated;
create index workout_template_recency_idx on public.workout_templates
  (gym_id,author_id,updated_at desc,id) where updated_at is not null;
