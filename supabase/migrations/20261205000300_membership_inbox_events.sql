alter table studio_private.communication_events drop constraint communication_events_kind_check,
  add constraint communication_events_kind_check check(kind in (
    'membership_expiring','membership_expired','workout_assigned','booking_confirmed','class_cancelled','class_rescheduled',
    'class_reminder','payment_recorded','payment_settled','payment_reversed','billing_due','trainer_assigned','trainer_ended',
    'class_waitlist_offer','crm_follow_up','announcement_published','membership_assigned','membership_renewed'
  ));

-- Only persisted successful term inserts can enqueue. Existing recipient
-- eligibility, preferences, delivery rules and event uniqueness apply.
create function studio_private.comm_membership_inserted()
returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
  perform studio_private.comm_enqueue(new.gym_id,studio_private.comm_member(new.gym_id,new.member_id),'member',
    case when new.previous_id is null then 'membership_assigned' else 'membership_renewed' end,
    new.id,'term_created',new.member_id);
  return new;
end $$;
revoke all on function studio_private.comm_membership_inserted() from public,anon,authenticated,service_role;
create trigger communication_membership after insert on public.membership_assignments
  for each row execute function studio_private.comm_membership_inserted();
grant studio_communication_owner to current_user with inherit false,set true;
grant create on schema studio_private to studio_communication_owner;
alter function studio_private.comm_membership_inserted() owner to studio_communication_owner;
revoke create on schema studio_private from studio_communication_owner;
revoke studio_communication_owner from current_user;
