# Phase 23 remaining release gates

The isolated local demo can exercise the four role workspaces, with external payments and delivery kept disabled. Production remains **NO-GO** pending the managed service and client acceptance evidence below.

## Managed services and operator readiness

| Area | Evidence still needed |
| --- | --- |
| Private exercise media | Native Storage **NOT VERIFIED**. With an isolated local Storage runtime, test real image and video uploads, byte and MIME validation, Storage policy enforcement, authorized download and video range playback, forbidden direct reads and signed URLs, delete/restore, and playback of historical references. PostgreSQL and application protocol tests cover the related metadata, authorization, and history rules. |
| Native PWA installation | **NOT VERIFIED**. Chrome and Edge loaded a valid manifest and reported zero installability errors. Their isolated Windows sessions returned `PWA.install` unavailable. Verify installation and relaunch in the supported desktop and mobile browser interfaces before release. |
| Managed Supabase | Verify the reviewed migration plan against the intended staging database, its executor and Data API exposure. Rehearse managed backup restoration. Exercise recovery and invitations with disposable operator and tenant accounts. No managed Supabase resources were changed during Phase 23. |
| Email and external communications | Verify invitation delivery and redirects with isolated SMTP, verified senders, controlled inboxes, and approved retry and consent policies. Confirm cancellation and opt-out behavior before enabling external delivery. |
| Payments | Exercise approved provider sandbox checkout, settlement, retries, duplicate webhooks and refunds with reconciliation. Confirm merchant, accounting, receipt and retention policy before enabling live payment features. Phase 23 made no real charges. |
| Product policy and acceptance | Confirm retention and privacy rules for health/progress, CRM, invitation and audit records. Confirm billing obligations and reversal rules, class lifecycle decisions, operator recovery and MFA ownership, and accessibility acceptance on the supported devices. |
| Operational performance | Measure query plans, latency and working-set size for populated tenants. Verify alerts and the release recovery process in staging before customer onboarding. |

## Final local browser rehearsal (2026-12-04)

- The first synthetic account-switch failure was caused by the browser harness deleting cookies while still on a protected page. The app's `BrowserLifecycle` session-marker guard correctly reloaded that page and the server redirected it to `/login?status=session-required`; the harness expected the exact bare `/login` URL. The corrected harness uses the application's Sign out action between synthetic accounts. No authentication or authorization control was bypassed.
- The local PostgreSQL 17.12 waitlist flow joined at position 1, filled-seat cancellation promoted the waiter, and acceptance persisted. A read-only query showed the accepted waitlist row, its active booking, and the prior booking marked cancelled. The Member page showed the accepted booking after a fresh navigation. The disposable cluster and its synthetic records were removed.
- The online checkout UI created a local simulated attempt and showed “No entry posted”. The simulator callback did not complete: Next's development compiler ran out of disk space (`os error 112`) compiling the callback route, and the UI reported a timeout. Settlement, receipt, refund and duplicate callback were therefore not verified in this browser rehearsal. Payment protocol and PostgreSQL tests at the trusted checkpoint had passed; this browser run does not supersede them.
- The local drive reached zero free bytes. The specific disposable browser-lab directory was removed and its listeners stopped. A native PostgreSQL restore test left `%TEMP%\studio-plans-race-i7Cq9z`; its server is stopped, but Windows denied access when cleanup was attempted, including with elevated execution. This temporary test directory remains an environment cleanup issue. Historical `.cache` runs were left untouched.
- Native PWA installation remains unverified. Earlier Chrome and Edge sessions reported a valid manifest and no installability errors, but their isolated sessions did not expose an install command. Offline fallback and reconnect behavior did pass separately.
- Native Supabase Storage remains unverified because no isolated Storage runtime was available. No cloud storage was used.
- Archive restore is **UNVERIFIED** in the final local rehearsal. The restore subcase failed and the combined native test run timed out; do not treat earlier PostgreSQL security/concurrency success as restore evidence.

The senior demo remains suitable only for its documented supervised synthetic walkthrough, with payment simulation and media verification disabled. Production remains **NO-GO** pending service, recovery, storage, payment-provider, and client-acceptance evidence.

## Priorities after the audit

1. Prove isolated Storage, managed Auth and SMTP, operator recovery, and staging restore using synthetic data. Record concrete evidence for release approval.
2. Run a provider sandbox for payments and communications. Verify replay, reconciliation, consent, failure recovery, and limits before enabling external delivery.
3. Define and validate simple retention signals with the client. Start with the existing deterministic inputs, explicit thresholds, and reviewable explanations. Approve data eligibility, tenant isolation, retention, and evaluation criteria before introducing any AI processing.
4. If approved, pilot read-only AI-assisted summaries with links to their underlying facts, human review, and usage limits. Defer autonomous messages, changes to membership or billing, and health recommendations pending separate review.
