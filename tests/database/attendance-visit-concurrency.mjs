import assert from "node:assert/strict";

export async function verifyAttendanceVisitConcurrency(root, connect) {
  const uuid = number => "68320000-0000-4000-8000-" + String(number).padStart(12, "0");
  const [admin, gym, member, plan] = [1, 2, 3, 4].map(uuid);
  await root.query("insert into auth.users(id,email,email_confirmed_at) values($1,'visit-concurrency@example.test',now())", [admin]);
  await root.query("insert into gyms(id,name,slug,status) values($1,'Visit concurrency fixture','local-visit-concurrency','active')", [gym]);
  await root.query("insert into gym_members(gym_id,user_id,role,status) values($1,$2,'gym_admin','active')", [gym, admin]);
  await root.query(`insert into gym_settings(gym_id,timezone,currency,opening_hours,attendance_visits_enabled)
    values($1,'UTC','USD','[null,null,null,null,null,null,null]',true)`, [gym]);
  await root.query("insert into members(id,gym_id,member_number,full_name) values($1,$2,'VISIT-1','Concurrency fixture')", [member, gym]);
  await root.query(`insert into membership_plans(id,gym_id,name,duration_months,price_minor,currency,currency_minor_digits)
    values($1,$2,'Concurrency month',1,500,'USD',2)`, [plan, gym]);
  await root.query(`insert into membership_assignments(gym_id,member_id,plan_id,starts_on,plan_name,duration_months,price_minor,currency,currency_minor_digits)
    values($1,$2,$3,(clock_timestamp() at time zone 'UTC')::date-1,'Concurrency month',1,500,'USD',2)`, [gym, member, plan]);
  const first = await connect();
  let second;
  try {
    second = await connect();
    for (const client of [first, second]) {
      await client.query("set role authenticated");
      await client.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
        [admin, JSON.stringify({ sub: admin, role: "authenticated", is_anonymous: false, amr: [{ method: "password" }] })]);
    }
    const checkIn = "select public.record_attendance($1,$2,(clock_timestamp() at time zone 'UTC')::date) as result";
    const checkout = "select public.close_attendance_visit($1,$2,$3,$4) as result";
    const race = async (query, args) => (await Promise.all([first.query(query, args), second.query(query, args)]))
      .map(result => result.rows[0].result).sort();
    assert.deepEqual(await race(checkIn, [gym, member]), ["already_checked_in", "recorded"]);
    const rows = (await root.query(`select attendance_date::text,checked_in_at::text from public.attendance
      where gym_id=$1 and member_id=$2`, [gym, member])).rows;
    assert.equal(rows.length, 1);
    const [{ attendance_date, checked_in_at }] = rows;
    assert.deepEqual(await race(checkout, [gym, member, attendance_date, checked_in_at]), ["closed", "stale"]);
    assert.equal((await root.query(`select count(*)::int as count from public.attendance
      where gym_id=$1 and member_id=$2 and checked_out_at >= checked_in_at`, [gym, member])).rows[0].count, 1);
  } finally {
    await Promise.all([first.end(), second?.end()]);
  }
}
