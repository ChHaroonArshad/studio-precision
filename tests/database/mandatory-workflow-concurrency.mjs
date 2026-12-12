import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyMandatoryWorkflowConcurrency(root,connect) {
  const id=n=>"73020000-0000-4000-8000-"+String(n).padStart(12,"0");
  const [gym,admin,coach,member,plan,term]=[1,2,3,4,5,6].map(id);
  await root.query("insert into auth.users(id,email,email_confirmed_at) values($1,'mandatory-race-admin@example.test',now()),($2,'mandatory-race-coach@example.test',now())",[admin,coach]);
  await root.query("insert into gyms(id,name,slug,status) values($1,'Mandatory workflow race','mandatory-workflow-correction-race','active')",[gym]);
  await root.query("insert into gym_members(gym_id,user_id,role,status) values($1,$2,'gym_admin','active'),($1,$3,'trainer','active')",[gym,admin,coach]);
  await root.query("insert into gym_settings(gym_id,timezone,currency,opening_hours) values($1,'UTC','USD','[null,null,null,null,null,null,null]')",[gym]);
  const inserted=await root.query("insert into members(id,gym_id,member_number,full_name) values($1,$2,'MANDATORY-RACE','Synthetic member') returning updated_at::text",[member,gym]);
  const revision=inserted.rows[0].updated_at;
  await root.query("insert into membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits) values($1,$2,'Race plan',1,1000,'USD',2)",[plan,gym]);
  await root.query(`insert into membership_assignments(id,gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
    values($1,$2,$3,$4,(now() at time zone 'UTC')::date-1,'Race plan',1,1000,'USD',2)`,[term,gym,member,plan]);

  const first=await connect();
  let second, competing;
  try {
    second=await connect();
    for(const db of [first,second]) {
      await db.query("set role authenticated; set statement_timeout='10s'");
      await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[admin,
        JSON.stringify({sub:admin,role:"authenticated",is_anonymous:false})]);
    }
    const call=async(db,sql,args)=>(await db.query(sql,args)).rows[0].outcome;
    const pid=(await second.query("select pg_backend_pid() as pid")).rows[0].pid;
    async function race(sql,a,b,winner,loser) {
      await first.query("begin");
      assert.equal(await call(first,sql,a),winner);
      competing=call(second,sql,b);
      void competing.catch(()=>{});
      let waited=false;
      for(let i=0;i<40 && !waited;i++) {
        waited=(await root.query("select wait_event_type='Lock' as waited from pg_stat_activity where pid=$1",[pid])).rows[0]?.waited===true;
        if(!waited) await delay(50);
      }
      assert(waited,"Concurrent requests must serialize on the tenant or member write");
      await first.query("commit");
      assert.equal(await competing,loser);
    }
    const availability=`select save_trainer_availability($1,$2,null,null,(now() at time zone 'UTC')::date+3+time '10:00',
      (now() at time zone 'UTC')::date+3+time '12:00',null,null,false) as outcome`;
    await race(availability,[gym,coach],[gym,coach],"saved","overlap");
    assert.equal(await call(first,"select recognize_billing_obligation($1,$2) as outcome",[gym,term]),"recognized");
    const pay="select record_manual_payment($1,$2,$3,500,'external_card','EXT-RACE-01','',null) as outcome";
    await race(pay,[gym,term,id(7)],[gym,term,id(8)],"recorded","duplicate_reference");
    const original=(await root.query("select id from payment_entries where gym_id=$1 and reversal_of is null",[gym])).rows[0].id;
    const correction="select record_manual_payment($1,$2,$3,$4,null,null,'Synthetic race correction',$5) as outcome";
    await race(correction,[gym,term,id(9),300,original],[gym,term,id(10),250,original],"reversed","excess_correction");
    const archive="select archive_member($1,$2,$3,'Synthetic archive race') as outcome";
    await race(archive,[gym,member,revision],[gym,member,revision],"archived","stale");
    assert.equal((await root.query("select count(*)::int as count from trainer_availability where gym_id=$1",[gym])).rows[0].count,1);
    const ledger=(await root.query(`select count(*)::int as count,
      sum(case when reversal_of is null then amount_minor else -amount_minor end)::int as net from payment_entries where gym_id=$1`,[gym])).rows[0];
    assert.deepEqual(ledger,{count:2,net:200});
    assert.equal((await root.query("select count(*)::int as count from studio_private.member_archival_events where gym_id=$1",[gym])).rows[0].count,1);
  } finally {
    await first.query("rollback").catch(()=>{});
    await competing?.catch(()=>{});
    await Promise.all([first.end(),second?.end()]);
  }
}
