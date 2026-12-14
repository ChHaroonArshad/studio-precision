import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import pg from "pg";

export function recurringFixtureDatabase(env) {
  if (env.NODE_ENV!=="development" || env.STUDIO_PAYMENT_SIMULATOR!=="1") return null;
  try {
    const url=new URL(env.STUDIO_RECURRING_FIXTURE_DATABASE_URL??"");
    return ["postgres:","postgresql:"].includes(url.protocol) && url.hostname==="127.0.0.1"
      && url.port && url.username && !url.search && !url.hash ? url.href : null;
  } catch {
    return null;
  }
}

export async function runRecurringEvidenceBatch(client, limit) {
  if (!Number.isInteger(limit) || limit<1 || limit>25) throw new Error("Use a batch size of 1–25.");
  const {rows:[role]}=await client.query(`select
    not (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)
    and pg_has_role(current_user,'studio_synthetic_recurring_worker','USAGE')
    and not has_any_column_privilege(current_user,'public.payment_entries','insert')
    and not has_any_column_privilege(current_user,'public.membership_assignments','insert')
    as allowed from pg_roles where rolname=current_user`);
  if (role?.allowed!==true) throw new Error("The recurring worker role is unavailable.");
  const totals={processed:0,review:0,stale:0,retried:0};
  for (let index=0;index<limit;index++) {
    const {rows:[row]}=await client.query("select studio_private.claim_synthetic_recurring_event() as claim");
    if (!row?.claim) break;
    const {event_id,lease_id}=row.claim;
    const parameters=[event_id,lease_id];
    let result;
    try {
      ({rows:[result]}=await client.query("select studio_private.review_synthetic_recurring_event($1,$2) as outcome",parameters));
    } catch (error) {
      if (error?.code!=="40001" && error?.code!=="40P01") throw error;
      const {rows:[retry]}=await client.query("select studio_private.retry_synthetic_recurring_event($1,$2) as scheduled",parameters);
      totals[retry?.scheduled ? "retried" : "stale"]++;
      continue;
    }
    const outcome=result?.outcome;
    if (!Object.hasOwn(totals,outcome)) throw new Error("Unexpected recurring evidence outcome.");
    totals[outcome]++;
  }
  return totals;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const connectionString=recurringFixtureDatabase(process.env);
  const limit=Number(process.argv[2]??"10");
  if (!connectionString || process.argv.length>3 || !Number.isInteger(limit) || limit<1 || limit>25) {
    console.error("Use development simulation mode with the restricted loopback worker and a batch size of 1–25.");
    process.exitCode=1;
  } else {
    const client=new pg.Client({connectionString,ssl:false,connectionTimeoutMillis:3000,statement_timeout:10000});
    client.on("error",()=>{process.exitCode=1;});
    try {
      await client.connect();
      console.log(JSON.stringify({mode:"simulated",...await runRecurringEvidenceBatch(client,limit)}));
    } catch {
      console.error("The batch did not finish. Its uncompleted leases can be reclaimed after expiry.");
      process.exitCode=1;
    } finally {
      await client.end();
    }
  }
}
