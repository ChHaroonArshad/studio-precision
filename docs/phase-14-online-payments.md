# Phase 14 online payments

The local milestone uses a disposable payment simulator. The production application currently has no enabled online payment provider or recurring mandate. The payment workflow preserves the existing distinction between a membership term, an explicitly confirmed billing obligation, and money received.

## Provider comparison and decision

| Provider | Checkout, sandbox, and notifications | Refunds, subscriptions, onboarding, and settlement |
| --- | --- | --- |
| Safepay | Express Checkout documents tracker creation, a short-lived passport, hosted checkout, server-side status retrieval, and signed merchant webhooks. A separate Raast protocol has its own signing rules. | The API describes refunds and subscriptions. **First sandbox candidate** because the hosted journey and verification steps are documented. Confirm which rails, refunds, recurring mandates, and settlement reports the particular merchant contract enables. [API reference](https://apidocs.getsafepay.com/) · [Express Checkout](https://safepay-docs.netlify.app/build-your-integration/express-checkout/?platform=web) · [Merchant signatures](https://safepay.alihamas.pk/docs/developers/webhooks/verify-hmac-signatures) · [Raast protocol](https://github.com/getsafepay/raast-docs/blob/main/guides/webhooks-delivery.mdx) |
| JazzCash | The public sandbox documentation describes hosted and API flows, transaction inquiries, secure hashes, and method-specific rules. | The documentation covers card capture and refund operations, with tokenization as a separate flow. Confirm recurring mandate availability, refund parity across rails, invoice references, and settlement exports with the merchant team. [JazzCash merchant documentation](https://sandbox.jazzcash.com.pk/SandboxDocumentation/v4.2/index.html) |
| Easypaisa | The merchant FAQ documents Mobile Account and OTC methods, onboarding, and settlement questions. Obtain the assigned merchant’s sandbox guide and notification protocol before writing a verifier. | Verify refund support by rail, recurring mandate availability, retry or expiry behavior, and settlement reporting during onboarding. [Easypaisa merchant FAQ](https://merchantportal.easypaisa.com.pk/faq/) |
| Stripe | Mature hosted Checkout and test mode, with documented raw-body webhook signature verification and replay checks. | Billing, refund, and connected-account direct charge support make it a future option where the merchant is eligible. Pakistan is absent from the listed Stripe Payments markets. [Availability](https://stripe.com/global) · [Webhooks](https://docs.stripe.com/webhooks) · [Direct charges](https://docs.stripe.com/connect/direct-charges) · [Subscriptions](https://docs.stripe.com/billing/subscriptions/overview) |

Use a separately approved merchant account or provider-supported direct settlement arrangement for each gym. Bind the merchant reference to one gym and resolve the transaction through that binding. A provider connection stores an opaque reference and status. Long-lived provider credentials belong in an approved secrets manager, with tenant-specific access, rotation, and incident procedures. Gym-member receipts and future charges for Studio Precision’s own SaaS subscription are separate products and accounting flows.

Use hosted checkout to keep payment instruments outside the application. `pg` is the only new runtime dependency. It lets a separately scoped database login call one private ingestion function with bound parameters. A public privileged RPC would enlarge the Data API surface, and a Supabase service-role key would have broader access. The simulator uses Node crypto, Zod, and the native Fetch API. Provider SDK adoption can be evaluated once the approved merchant contract is known.

## Financial state transitions

1. A verified Member starts checkout on their own confirmed, outstanding obligation. PostgreSQL derives the gym, linked customer, merchant, exact remaining minor units, and currency. The request ID is idempotent. A per-gym write lock and unique open-checkout constraint serialize competing operations. A manual payment posts through the same ledger lock.
2. Initiated, pending, authorized, failed, and cancelled attempts carry no ledger value. The landing page reads persisted status and accepts no browser claim as settlement.
3. A signed event must match the provider, merchant, registered transaction, and exact amount and currency. The inbox deduplicates provider event IDs. A confirmed matching settlement appends one online receipt and updates the balance atomically. Old pending or failure notifications can’t regress a settled receipt.
4. A Gym Admin can request a full simulator refund. Only verified refund evidence appends the linked reversal. It restores the balance without changing the original receipt. A verified dispute flags reconciliation without assuming any financial movement.
5. If a refund arrives before settlement or an already-covered balance receives a late settlement, keep the verified notice and flag the attempt for reconciliation. The amount stays out of the ledger until allocation can be verified. New collection on that obligation remains held. A review-resolution workflow and verification against a provider’s expiry and cancellation guarantees are required before provider activation.

New metadata lives in `studio_private`. Public wrappers are invoker functions with explicit authenticated permissions. The function owner cannot log in, bypass RLS, or create functions after migration. The ingestion role has access to one private function and no direct ledger grants. Get a verified-TLS, database-scoped credential with only that role before enabling any future provider inbox. Keep `studio_private` outside the hosted Data API’s exposed schemas and extra search path.

Reporting recognizes gross collections by method, reversals including confirmed refunds, net collections, and outstanding amounts from the same ledger. The online amount is gross minus cash and bank-transfer gross using exact integers. The underlying membership timeline never changes from a financial event.

Browser verification surfaced a native form issue before hydration. The application sends same-origin referrers so browser POSTs keep their origin and Next.js can validate it. Cross-origin referrers remain suppressed. Recovery and invitation pages retain their privacy-specific policies. Form motion now starts from a still server frame and follows the browser’s reduced-motion preference after hydration.

## Renewal preferences

Members can opt in to a renewal review date derived from their stored terms, or cancel that preference. This is a local review schedule with no automatic billing. It creates no membership, billing obligation, mandate, or payment. A later approved provider integration must handle consent evidence, scope and revocation, due dates, payment retries, notices, and verified settlement separately. Long-lived payment instruments and raw card information are never collected here.

## Reproduce the local lab

1. Point `STUDIO_TEST_POSTGRES_BIN` at a local PostgreSQL 17+ `bin` directory containing `initdb` and `pg_ctl`. Launch `node scripts/payment-lab.mjs` from the repository. It starts its own loopback-only disposable cluster, test Auth fixture, and development server. It does not read the workspace’s hosted Supabase settings.
2. Open one of the two URLs printed by the lab. Sign in as the local Member `billing-member@example.test` or Gym Admin `billing-admin@example.test`. Both use the public synthetic password fixture in `tests/auth.integration.test.mjs`. The lab starts with one confirmed PKR 2,000 obligation.
3. Start checkout as Member. Exercise pending, authorization, failure, cancellation, timeout, and verified settlement. Observe the status, history, and linked receipt. Use the Gym Admin page to request and confirm a full refund. After reload, inspect the original receipt, refund receipt, and outstanding balance.
4. Stop with Ctrl+C to shut down the child services and remove the disposable fixture. The simulator rejects requests in production and requires loopback app, Auth, and PostgreSQL services, an explicit process flag, and a per-run signing secret.

`node --test tests/payments.protocol.test.mjs` checks raw-byte authentication and freshness. The new pgTAP suite checks exact values, role and tenant boundaries, replay handling, state ordering, and reports. The existing native PostgreSQL race harness now exercises competing checkout, settlement, and refund calls.

## Safepay sandbox activation gate

The isolated Safepay transport implements the documented PKR tracker and passport setup. It has no application caller. The merchant signature verifier has synthetic coverage. Real merchant responses, reporter data, notification payloads, and their event identities remain unverified.

- Obtain a separately approved sandbox merchant, its permitted payment methods, merchant key, private API secret, and merchant webhook signing secret through the secure credential workflow.
- Use isolated staging with TLS and a signed merchant test endpoint. Bind the returned tracker to the approved local attempt **before** returning the checkout URL. Confirm that the signed notification identifies the expected merchant, tracker, event ID and captured amount. Define a stable deduplication key from their documented event identity. Never log raw capture data, API headers, or the passport.
- Rehearse timeout recovery with server-to-server status lookup and a durable attempt-to-provider binding. Never blindly create another tracker after an unknown network result. Reconcile gross amounts, fees, payouts, refunds, disputes, and late notices to the merchant’s dashboard or settlement report.
- Obtain approval for authorized merchant ownership, currency and fees, refund and dispute procedures, recurring consent, and audit retention. SaaS production release and live payment collection require distinct approval.
