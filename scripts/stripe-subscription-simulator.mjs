import { createHash } from "node:crypto";
import { reconciledSubscriptionInvoice, verifySubscriptionEvent } from "../src/lib/payments/stripe-subscription-protocol.ts";

// Pass a connection to the restricted worker in the disposable database.
export async function enqueueSubscriptionEvidence(client, { gym, member, period }, endpoint, raw, signature, now) {
  const event=verifySubscriptionEvent(raw,signature,endpoint,now);
  if (!event) return "rejected";
  if (!["invoice.paid","invoice.payment_failed","invoice.voided"].includes(event.type)) return "observed";
  const result=await client.query("select studio_private.enqueue_synthetic_recurring_event($1,$2,$3,$4,$5,$6,$7) as outcome",[
    gym,member,period,event.data.object.id,event.id,event.type,createHash("sha256").update(raw).digest("hex"),
  ]);
  return result.rows[0]?.outcome;
}

// A disposable simulator for one synthetic endpoint. It has no provider transport or ledger.
export function createSubscriptionSimulation({ account, secrets, approvedCycles }) {
  const endpoint = { expectedAccount: account, secrets: [...secrets] };
  const cycles = new Map();
  const reservedObligations = new Set();
  for (const cycle of approvedCycles) {
    if (cycle?.account !== account || !cycle.invoice || !cycle.obligation
      || cycles.has(cycle.invoice) || reservedObligations.has(cycle.obligation)) {
      throw new Error("Expected unique synthetic invoice and obligation bindings for one account.");
    }
    cycles.set(cycle.invoice, Object.freeze({ ...cycle }));
    reservedObligations.add(cycle.obligation);
  }
  const events = new Map();
  const invoices = new Map();
  const payments = new Set();
  const statusOnly = new Set(["invoice.finalized", "invoice.payment_failed", "invoice.payment_action_required", "invoice.voided"]);

  return {
    receive(raw, signature, now, providerEvidence) {
      const event = verifySubscriptionEvent(raw, signature, endpoint, now);
      if (!event) return { outcome: "rejected" };

      const digest = createHash("sha256").update(raw).digest("hex");
      const previous = events.get(event.id);
      if (previous && previous !== digest) return { outcome: "event_conflict" };
      events.set(event.id, digest);
      const invoice = event.data.object.id;
      const cycle = cycles.get(invoice);
      if (!cycle || (event.type !== "invoice.paid" && !statusOnly.has(event.type))) {
        return { outcome: "observed" };
      }
      if (invoices.has(invoice)) return { outcome: "already_reconciled" };
      if (statusOnly.has(event.type)) return { outcome: "observed" };

      // Missing or inconsistent reads can be retried with the same signed event.
      const posting = providerEvidence && reconciledSubscriptionInvoice(cycle, providerEvidence);
      if (!posting) return { outcome: "awaiting_evidence" };
      if (payments.has(posting.intent)) return { outcome: "payment_conflict" };
      payments.add(posting.intent);
      invoices.set(invoice, posting);
      return { outcome: "reconciled", posting: { ...posting } };
    },
    snapshot() {
      return { events: events.size, postings: [...invoices.values()].map(posting => ({ ...posting })) };
    },
  };
}
