import { randomUUID } from "node:crypto";

export async function seedRetentionFixtures(db, { gym, admin, trainer, customer, plan }) {
  const member = randomUUID();
  await db.query(`insert into public.members(id,gym_id,member_number,full_name)
    values($1,$2,'QA-RENEWAL','Synthetic Renewal Member')`, [member, gym]);
  await db.query(`insert into public.membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
    select gym_id,$1,id,(now() at time zone 'Asia/Karachi')::date-20,name,duration_months,price_minor,currency,currency_minor_digits
    from public.membership_plans where (gym_id,id)=($2,$3)`, [member, gym, plan]);
  await db.query(`insert into public.attendance(gym_id,member_id,timezone,checked_in_at)
    select $1,$2,'Asia/Karachi',(((now() at time zone 'Asia/Karachi')::date-d+time '11:30') at time zone 'Asia/Karachi')
    from unnest(array[3,31,35,41,49]) d`, [gym, customer]);
  const template = randomUUID();
  await db.query(`insert into public.workout_templates(id,gym_id,author_id,name,notes) values($1,$2,$3,'Synthetic Practice','')`, [template, gym, trainer]);
  await db.query(`insert into public.workout_assignments(gym_id,member_id,template_id,template_revision,request_id,scheduled_on,
    timezone,title,notes,prescription,assigned_at,completed_at)
    select $1,$2,$3,1,gen_random_uuid(),(now() at time zone 'Asia/Karachi')::date-d,'Asia/Karachi',
      'Synthetic Practice','','[{"synthetic":true}]',now()-interval '40 days',case when d=4 then now()-interval '4 days' end
    from unnest(array[4,6,8]) d`, [gym, customer, template]);
  const kind = randomUUID();
  await db.query(`insert into public.class_types(id,gym_id,trainer_id,title,description,duration_minutes,capacity)
    values($1,$2,$3,'Synthetic Community Flow','',30,1)`, [kind, gym, trainer]);
  const { rows: sessions } = await db.query(`insert into public.class_sessions(gym_id,type_id,trainer_id,instructor,title,description,
    timezone,starts_at,ends_at,capacity) select $1,$2,$3,'Synthetic Trainer','Synthetic Community Flow','','Asia/Karachi',
      now()+d*interval '1 day',now()+d*interval '1 day'+interval '30 minutes',1 from unnest(array[-39,-36,-5,-3,2]) d
    returning id,starts_at`, [gym, kind, trainer]);
  sessions.sort((left,right) => left.starts_at - right.starts_at);
  for (const [index, session] of sessions.slice(0,4).entries()) {
    await db.query(`insert into public.class_bookings(gym_id,session_id,member_id,request_id,booked_at)
      values($1,$2,$3,gen_random_uuid(),$4::timestamptz-interval '1 hour')`,
    [gym, session.id, index<2 ? customer : member, session.starts_at]);
  }
  const lead = randomUUID();
  await db.query(`insert into studio_private.crm_leads(id,gym_id,name,source,created_at,stage,converted_member)
    values($1,$2,'Synthetic Private Lead','walk_in',now()-interval '15 days','converted',$3)`, [lead, gym, member]);
  await db.query(`insert into studio_private.crm_activity(gym_id,lead_id,actor,request_id,kind,request_hash,result,occurred_at)
    values($1,$2,$3,gen_random_uuid(),'convert',sha256('synthetic retention'::bytea),$4,now()-interval '5 days')`,
  [gym, lead, admin, member]);
}
