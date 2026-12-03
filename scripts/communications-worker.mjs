import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import pg from "pg";
import { runCommunicationBatch, simulationScenarios, simulatorDatabaseUrl } from "./lib/communication-simulator.mjs";

const connectionString = simulatorDatabaseUrl(process.env);
if (!connectionString) {
  console.error("The communication simulator requires explicit development mode and a loopback PostgreSQL worker login.");
  process.exit(1);
}

const { values } = parseArgs({ options: {
  email: { type: "string" }, sms: { type: "string" }, whatsapp: { type: "string" }, limit: { type: "string", default: "20" },
} });
const { limit, ...scenarios } = values;
if (!/^[1-9]\d?$/.test(limit) || Number(limit) > 50 || Object.values(scenarios).some(value => !simulationScenarios.includes(value))
  || scenarios.email === "invalid_template" || scenarios.sms === "invalid_template" || scenarios.whatsapp === "rate_limited") {
  console.error("Use a compatible channel scenario and a batch limit between 1 and 50.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString, ssl: false, max: 1, connectionTimeoutMillis: 3000, statement_timeout: 10000 });
try {
  const counts = await runCommunicationBatch(pool, { scenarios, limit: Number(limit), secret: randomBytes(32) });
  console.log(JSON.stringify({ mode: "simulated", ...counts }));
} catch {
  console.error("The simulated batch could not complete. Any unfinished leases will expire.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
