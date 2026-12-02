import "server-only";

import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { signSimulatorEvent, verifySimulatorEvent, type CheckoutRequest, type PaymentEvidence } from "./protocol";

export const simulatorOutcome = z.enum(["settled", "pending", "authorized", "failed", "cancelled", "timeout", "refunded"]);
type Outcome = z.infer<typeof simulatorOutcome>;
let pool: Pool | undefined;

function localUrl(value: string | undefined, protocols: string[]) {
  try {
    const url = new URL(value ?? "");
    return protocols.includes(url.protocol) && url.hostname === "127.0.0.1" && url.port && !url.search && !url.hash ? url : null;
  } catch {
    return null;
  }
}

function configuration() {
  if (process.env.NODE_ENV !== "development" || process.env.STUDIO_PAYMENT_SIMULATOR !== "1") return null;
  const database = localUrl(process.env.STUDIO_PAYMENT_INGEST_DATABASE_URL, ["postgres:", "postgresql:"]);
  const api = localUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, ["http:"]);
  const app = localUrl(process.env.STUDIO_PAYMENT_SIMULATOR_ORIGIN, ["http:"]);
  const secret = process.env.STUDIO_PAYMENT_SIMULATOR_SECRET;
  if (!database || !api || !app || !secret || secret.length < 32) return null;
  return { database, app, secret };
}

export function simulatorAvailable() {
  return configuration() !== null;
}

export async function receiveSimulatorNotification(evidence: PaymentEvidence) {
  const config = configuration();
  if (!config) return { status: 404 };
  const event = verifySimulatorEvent(config.secret, evidence);
  if (!event) return { status: 401 };
  if (!pool) {
    pool = new Pool({ connectionString: config.database.href, max: 2, connectionTimeoutMillis: 1500, statement_timeout: 3500, ssl: false });
    pool.on("error", handleIdleConnectionError);
  }
  const client = await pool.connect().catch(() => null);
  if (!client) return { status: 503 };
  try {
    const scope = await client.query<{ allowed: boolean }>(`select not (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb)
      and pg_has_role(current_user,'studio_online_ingest','USAGE') as allowed from pg_roles where rolname=current_user`);
    if (scope.rows[0]?.allowed !== true) return { status: 503 };
    const verdict = await client.query<{ outcome: string }>(
      "select studio_private.apply_payment_event('simulator',$1,$2,$3,$4,$5::bigint,$6) as outcome",
      [event.merchant, event.transaction, event.event, event.kind, event.amount, event.currency],
    );
    const outcome = verdict.rows[0]?.outcome;
    return { status: outcome === "unknown" || outcome === "mismatch" ? 409 : 200, outcome };
  } catch {
    return { status: 503 };
  } finally {
    client.release();
  }
}

function handleIdleConnectionError() {
  // pg discards failed idle connections. No provider data belongs in logs.
}

export async function dispatchSimulatorEvent(details: CheckoutRequest, outcome: Outcome) {
  const config = configuration();
  if (!config) return null;
  const body = Buffer.from(JSON.stringify({ ...details, event: randomUUID(), kind: outcome === "timeout" ? "pending" : outcome }));
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const response = await fetch(new URL("/api/payments/simulator", config.app), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-studio-timestamp": timestamp,
        "x-studio-signature": signSimulatorEvent(config.secret, timestamp, body),
      },
      body: new Uint8Array(body),
      redirect: "error",
      signal: AbortSignal.timeout(2800),
    });
    if (outcome === "timeout") return null;
    return response.ok ? (await response.json() as { outcome?: string }).outcome ?? null : null;
  } catch {
    return null;
  }
}
