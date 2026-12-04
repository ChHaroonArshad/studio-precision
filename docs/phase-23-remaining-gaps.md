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

## Priorities after the audit

1. Prove isolated Storage, managed Auth and SMTP, operator recovery, and staging restore using synthetic data. Record concrete evidence for release approval.
2. Run a provider sandbox for payments and communications. Verify replay, reconciliation, consent, failure recovery, and limits before enabling external delivery.
3. Define and validate simple retention signals with the client. Start with the existing deterministic inputs, explicit thresholds, and reviewable explanations. Approve data eligibility, tenant isolation, retention, and evaluation criteria before introducing any AI processing.
4. If approved, pilot read-only AI-assisted summaries with links to their underlying facts, human review, and usage limits. Defer autonomous messages, changes to membership or billing, and health recommendations pending separate review.
