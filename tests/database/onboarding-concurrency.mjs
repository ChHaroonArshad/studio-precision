import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// The caller supplies the disposable migration-test database and its paired connections.
export async function verifyOnboardingConcurrency(root, connect, dataDirectory) {
  const { rows: [database] } = await root.query("select current_user as role,current_setting('data_directory') as data");
  assert.equal(database.role, "synthetic_root");
  assert.equal(database.data.replaceAll("\\", "/"), dataDirectory.replaceAll("\\", "/"));
  const owner = "67910000-0000-4000-8000-000000000001";
  const memberAccount = "67910000-0000-4000-8000-000000000002";
  const memberId = "67910000-0000-4000-8000-000000000003";
  const inviteId = "67910000-0000-4000-8000-000000000004";
  const memberEmail = "concurrent-onboarding-member@example.test";
  const token = "7".repeat(64);
  const digest = createHash("sha256").update(token).digest("hex");
  const clients = [];
  async function actor(client, id) {
    await client.query("set role authenticated");
    await client.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ sub:id, role:"authenticated", is_anonymous:false, amr:[{method:"password"}] })]);
  }
  try {
    await root.query("update studio_private.local_onboarding_switch set enabled=true");
    await root.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now())",
      [owner,"concurrent-onboarding-owner@example.test",memberAccount,memberEmail]);
    clients.push(await connect(), await connect());
    await Promise.all(clients.map(client => actor(client, owner)));
    const provision = "select public.provision_verified_owner('Concurrent owner','Concurrency gym','onboarding-concurrency','UTC','USD',true) as outcome";
    const owners = await Promise.all(clients.map(client => client.query(provision).then(result => result.rows[0].outcome)));
    assert.equal(owners[0].kind, "ready");
    assert.deepEqual(owners[0], owners[1]);
    const gym = owners[0].gym;
    await root.query("insert into public.members(id,gym_id,member_number,full_name) values($1,$2,'RACE-1','Concurrent member')",[memberId,gym]);
    const issue = await clients[0].query("select public.manage_tenant_invitation($1,$2,null,$3,'member',$4,$5,'issue') as outcome",
      [gym,inviteId,memberEmail,memberId,digest]);
    assert.equal(issue.rows[0].outcome,"issued");
    await Promise.all(clients.map(client => actor(client, memberAccount)));
    const results = await Promise.all(clients.map(client => client.query("select public.accept_tenant_invitation($1,'Concurrent member') as outcome",
      [token]).then(result=>result.rows[0].outcome)));
    assert.deepEqual(results.sort(),["accepted","already_accepted"]);
    const stored = await root.query(`select
      (select count(*)::int from studio_private.owner_provisions where actor_id=$1) as provisions,
      (select count(*)::int from public.members where gym_id=$2 and user_id=$3) as links,
      (select count(*)::int from studio_private.onboarding_audit where gym_id=$2 and action='tenant_invitation_accepted') as accepts`,
      [owner,gym,memberAccount]);
    assert.deepEqual(stored.rows[0],{provisions:1,links:1,accepts:1});
  } finally {
    await Promise.all(clients.map(client => client.end()));
  }
}
