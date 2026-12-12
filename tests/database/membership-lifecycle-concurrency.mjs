import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyMembershipLifecycleRace(root, connect) {
  const id = n => "71590000-0000-4000-8000-" + String(n).padStart(12,"0");
  const [admin,gym,member,plan,term]=[1,2,3,4,5].map(id);
  await root.query("insert into auth.users(id,email,email_confirmed_at) values($1,'membership-race@example.test',now())",[admin]);
  await root.query("insert into gyms(id,name,slug,status) values($1,'Lifecycle race','lifecycle-race-fixture','active')",[gym]);
  await root.query("insert into gym_members(gym_id,user_id,role,status) values($1,$2,'gym_admin','active')",[gym,admin]);
  await root.query("insert into gym_settings(gym_id,timezone,currency,opening_hours) values($1,'UTC','USD','[null,null,null,null,null,null,null]')",[gym]);
  await root.query("insert into members(id,gym_id,member_number,full_name) values($1,$2,'RACE-1','Synthetic member')",[member,gym]);
  await root.query("insert into membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits) values($1,$2,'Race term',1,1000,'USD',2)",[plan,gym]);
  await root.query(`insert into membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
    values($1,$2,$3,$4,(clock_timestamp() at time zone 'UTC')::date-1,'Race term',1,1000,'USD',2)`,[term,gym,member,plan]);

  const first=await connect();
  let second, contender;
  try {
    second=await connect();
    for (const client of [first,second]) {
      await client.query("set role authenticated");
      await client.query("set statement_timeout='10s'");
      await client.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[admin,
        JSON.stringify({sub:admin,role:"authenticated",is_anonymous:false,amr:[{method:"password"}]})]);
    }
    const command="select public.transition_membership($1,$2,0,$3,'Race comparison',true) as outcome";
    await first.query("begin");
    assert.equal((await first.query(command,[gym,term,"suspend"])).rows[0].outcome,"saved");
    const pid=(await second.query("select pg_backend_pid() as pid")).rows[0].pid;
    contender=second.query(command,[gym,term,"cancel"]);
    // Keep a rejection handled while checking the actual PostgreSQL wait event.
    void contender.catch(()=>{});
    let locked=false;
    for(let i=0;i<30&&!locked;i++){
      locked=(await root.query("select wait_event_type='Lock' as locked from pg_stat_activity where pid=$1",[pid])).rows[0]?.locked===true;
      if(!locked)await delay(50);
    }
    assert(locked,"The competing transaction did not wait on the membership write");
    await first.query("commit");
    assert.equal((await contender).rows[0].outcome,"stale");
    const state=(await root.query("select access_state,access_revision from public.membership_assignments where id=$1",[term])).rows[0];
    assert.deepEqual(state,{access_state:"suspended",access_revision:1});
    assert.equal((await root.query("select count(*)::int as count from studio_private.membership_access_events where term_id=$1",[term])).rows[0].count,1);
  } finally {
    await first.query("rollback").catch(()=>{});
    await contender?.catch(()=>{});
    await Promise.all([first.end(),second?.end()]);
  }
}
