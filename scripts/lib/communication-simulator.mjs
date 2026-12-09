import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { communicationTemplates } from "../../src/lib/communications/model.ts";

const callbackPayload = z.strictObject({ id: z.uuid(), lease: z.uuid(), event: z.uuid(), delivered: z.boolean() });
const channel = z.enum(["email", "sms", "whatsapp"]);
const jobSchema = z.strictObject({
  state: z.literal("leased"), id: z.uuid(), lease: z.uuid(), channel,
  kind: z.string(), attempt: z.number().int().min(1).max(4), generation: z.number().int().min(0).max(1),
});

export const simulationScenarios = [
  "delivered", "accepted", "rejected", "invalid_recipient", "timeout", "retryable",
  "permanent", "invalid_template", "rate_limited", "callback_rejected", "callback_replay",
];

export function simulatorDatabaseUrl(env) {
  if (env.NODE_ENV !== "development" || env.STUDIO_COMMUNICATION_SIMULATOR !== "1") return null;
  try {
    const url = new URL(env.STUDIO_COMMUNICATION_DATABASE_URL);
    return ["postgres:", "postgresql:"].includes(url.protocol)
      && url.hostname === "127.0.0.1" && Boolean(url.port) && Boolean(url.username)
      && !url.search && !url.hash && url.pathname.length > 1 ? url.href : null;
  } catch {
    return null;
  }
}

function signature(secret, timestamp, raw) {
  return createHmac("sha256", secret).update(timestamp + ".").update(raw).digest("hex");
}

export function signSimulationCallback(secret, timestamp, body) {
  const raw = Buffer.from(JSON.stringify(body), "utf8");
  return { raw, timestamp, signature: signature(secret, timestamp, raw) };
}

export function verifySimulationCallback(secret, { raw, timestamp, signature: supplied }, now = Date.now()) {
  if (!Buffer.isBuffer(raw) || raw.length > 1024 || typeof timestamp !== "string" || !/^\d{10}$/.test(timestamp)
    || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300
    || typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied)) return null;
  const expected = signature(secret, timestamp, raw);
  if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"))) return null;
  try {
    return callbackPayload.parse(JSON.parse(raw.toString("utf8")));
  } catch {
    return null;
  }
}

export function renderSimulationEmail(kind) {
  if (typeof kind !== "string" || !Object.hasOwn(communicationTemplates, kind)) return null;
  const template = communicationTemplates[kind];
  return {
    subject: "Studio Precision | " + template.title,
    text: template.text + "\n\nSign in to Studio Precision to view this update in your workspace.",
  };
}

function externalChannel(supported) {
  return {
    dispatch(scenario) {
      if (scenario === "invalid_template" && supported !== "whatsapp") throw new Error("Invalid-template simulation requires WhatsApp.");
      if (scenario === "rate_limited" && supported === "whatsapp") throw new Error("This rate-limit scenario applies to email and SMS.");
      if (["delivered", "accepted", "callback_rejected", "callback_replay"].includes(scenario)) return "accepted";
      return scenario;
    },
  };
}

// In-app delivery commits with its source event. External adapters have independent capability and channel configuration.
const adapters = { email: externalChannel("email"), sms: externalChannel("sms"), whatsapp: externalChannel("whatsapp") };

export async function runCommunicationBatch(pool, { scenarios = {}, limit = 20, secret }) {
  const scope = await pool.query(`select not (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb)
    and pg_has_role(current_user,'studio_communication_worker','USAGE') as allowed from pg_roles where rolname=current_user`);
  if (scope.rows[0]?.allowed !== true) throw new Error("The simulator requires a restricted local worker login.");
  const count = { planned: 0, attempts: 0, accepted: 0, confirmations: 0, replaysIgnored: 0 };
  count.planned = (await pool.query("select studio_private.comm_plan_reminders() as result")).rows[0].result;
  for (let index = 0; index < limit; index++) {
    const result = (await pool.query("select studio_private.comm_claim() as job")).rows[0].job;
    if (!result) break;
    if (result.state === "skipped" || result.state === "deferred") continue;
    const item = jobSchema.parse(result);
    const scenario = scenarios[item.channel] ?? "delivered";
    const email = item.channel === "email" ? renderSimulationEmail(item.kind) : undefined;
    const outcome = email === null ? "invalid_template" : adapters[item.channel].dispatch(scenario);
    count.attempts++;
    const acknowledged = (await pool.query("select studio_private.comm_result($1,$2,$3) as ok", [item.id, item.lease, outcome])).rows[0].ok;
    if (!acknowledged) continue;
    count.accepted++;
    if (scenario === "accepted") continue;

    const timestamp = String(Math.floor(Date.now() / 1000));
    const message = signSimulationCallback(secret, timestamp, {
      id: item.id, lease: item.lease, event: item.lease, delivered: scenario !== "callback_rejected",
    });
    const callback = verifySimulationCallback(secret, message);
    if (!callback) throw new Error("The synthetic callback was rejected.");
    const args = [callback.id, callback.lease, callback.event, callback.delivered];
    const submitted = (await pool.query("select studio_private.comm_callback($1,$2,$3,$4) as ok", args)).rows[0].ok;
    if (submitted) count.confirmations++;
    if (scenario === "callback_replay") {
      const replay = (await pool.query("select studio_private.comm_callback($1,$2,$3,$4) as ok", args)).rows[0].ok;
      if (!replay) count.replaysIgnored++;
    }
  }
  return count;
}
