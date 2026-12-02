# Studio Precision delivery backlog

Phases 9 and 10 establish class and payment records locally. Hosted activation requires separate approval for the exact migrations and a review of the client rules in each phase's notes.

## 11. Reports and analytics

1. Agree on the definitions for active memberships, renewals, collected payments, reversals, attendance, booking utilisation, and cancelled classes. Define the gym-local date rules for each metric and how a timezone change affects existing reports.
2. Build Gym Admin reports first. Use the existing membership snapshots, attendance dates, class bookings, and payments ledger behind tenant-scoped, read-only queries. Reconcile payment totals against receipt and reversal history before presenting them to users.
3. Add period comparisons and permission-checked exports after the dashboard totals agree with the operational pages. Test empty periods, cross-gym denial, timestamp boundaries, repeated reversals, cancelled sessions, and CSV values that resemble formulas.

## 12. Platform operations and provisioning

1. Define platform operator permissions, account recovery, mandatory MFA, approval requirements, and the audit retention period. Separate platform authorization from tenant membership before enabling a protected platform portal.
2. Build an idempotent gym provisioning workflow with an audited first Admin invitation. Cover expired invitations, duplicate requests, partial failure, and tenant access denial during setup.
3. Add platform status and support tools with narrowly scoped operations. Define which high-impact actions, such as suspending a gym, need human approval. Record the actor, target, reason, timestamp, and outcome. Keep private customer data outside ordinary platform access.

## 13. Security hardening and launch

1. Review effective hosted Data API permissions, private schema exposure, authenticated and anonymous route boundaries, secrets, and role changes. Rehearse migrations and backups against a disposable Supabase environment and prove that a backup can be restored.
2. Add operational monitoring, limits on expensive requests, safe logging, and incident runbooks. Run load tests for attendance, the final class seat, simultaneous payments, and tenant-scoped reports.
3. Complete accessibility, device coverage, client acceptance, and launch readiness reviews. Confirm retention, receipt and tax requirements, and any future payment gateway separately before extending the ledger.
