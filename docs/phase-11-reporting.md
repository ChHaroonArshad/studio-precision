# Gym reporting and reconciliation

Gym Admins open **Reports & reconciliation** from their gym workspace at `/gyms/[gymId]/admin/reports`. The default period is the last 30 gym-local calendar days through today. Both dates in the filter are inclusive. The maximum is 366 days. A configured gym timezone is required. Filters apply to the overview, CSV, and payment reconciliation. Payment search matches a member name or number. Individual receipts retain the existing billing permissions.

## What the reports measure

| Report | Definition |
| --- | --- |
| Memberships | At the close of the selected end date, each member with a term is counted once. An in-effect term takes precedence, then an upcoming term, then the latest expired term. A term expires on its stored exclusive expiry date. Renewals count successor terms that start within the period. Active plan distribution uses the saved plan label and combines equal labels. |
| Attendance | Each check-in contributes to its original stored gym-local attendance date. |
| Workouts | Scheduled counts use the saved scheduled date. Completions use the local date of the completion timestamp in the assignment's saved timezone. |
| Trainer assignments | Start and end events are counted in the period. An assignment in effect and its distinct trainer contribute to the period-close totals. These timestamps use the gym's current timezone for reporting cutoffs. |
| Classes | Sessions are grouped by the saved local start date. The reporting cutoff also uses the saved session timezone. The report counts bookings for those sessions, member cancellations, seats affected by class cancellation, and completed sessions. Utilization divides occupied seats by total capacity across completed sessions. Class attendance tracking is outside this metric. |
| Collections | Gross cash and bank transfers are recorded payments in the selected period. Reversals are reported in their recorded period. Net equals gross minus reversed amounts and can be negative for a period. |
| Balances | Billed, outstanding, partial, and settled totals consider terms that started by the end date and ledger entries recorded through that date. Future term obligations appear in the balance totals once the term starts. Collections for an advance payment still appear in the period recorded. |

Today is reported through the current time where timestamp cutoffs apply. Trends use daily groups for up to 31 days and seven-day groups starting from the selected first day for longer ranges. Reports use the current stored history, including any terms recorded later with backdated start dates. Gym settings changes preserve recorded attendance, workout, class, and payment dates. The report groups currency totals separately and transfers integer minor units as strings.

## Access and exports

`20261202000300_gym_reporting.sql` adds a restricted, read-only role with column grants and gym-admin-scoped RLS policies on the input tables. The public RPC uses the caller's permanent identity and active Gym Admin membership. The underlying function is in `studio_private`, which must stay outside the Data API schema list and extra search path. Existing source-table grants and policies stay in place. No new table write access is needed.

The summary CSV uses the same authorization and filters as the overview. It includes counts, plan labels and aggregate amounts. Individual receipt references, customer names, member numbers, and staff notes remain in the authorized receipt workflow. Text is escaped and formula-like values are neutralized. Very large minor-unit integers are written as text to preserve their full precision in spreadsheets.

## Phase 9 and 10 deployment review

The hosted Gym-Management development project, `doudsjfajxbpdpnxawkb`, was verified read-only. It reported PostgreSQL 17.12, a migration history ending at `20261201000300`, the expected tenant and membership dependencies, and the required catalog privileges for `postgres`. No Phase 9 or 10 naming conflicts were found. Exposed schemas were `public` and `graphql_public`. The extra search path was `public` and `extensions`.

The catalog history compared with the reviewed Phase 10 checkpoint `ec6877c` gives this pending order:

1. `20261202000100_class_scheduling.sql`
2. `20261202000200_manual_billing.sql`

A secure database password is needed for a fresh verified-TLS CLI dry-run. Use an isolated checkout of `ec6877c` for the two-migration plan. Phase 11 adds a third migration on the feature branch. Confirm the two filenames in the CLI output before considering a separately approved deployment.

Decisions to confirm before rollout:

- **Classes.** Eligibility uses the class's local date, an active customer link, and an active instructor at booking. Members can cancel until the session starts. The seat and schedule constraints are enforced in PostgreSQL. Any booking history prevents an edit, so staff cancel and replace the session. Weekly series contain up to eight sessions and succeed together. A revoked member's existing reservation can still hold a seat. Confirm the preferred seat-release policy and acceptable treatment of daylight-saving transitions. The current implementation rejects a nonexistent local time or a session crossing an offset change and uses PostgreSQL's standard interpretation for ambiguous times.
- **Billing.** Each saved membership term is treated as an obligation, including existing historical terms. Admins confirm receipt manually and provide a reference for bank transfers. Overpayment is rejected. Reversals must cover the full original payment and include a reason. Corrections can be recorded as a new payment. Approve treatment of legacy terms, bank references, receipt format and retention, and whether partial refunds belong in a later phase. Taxes and automated payment verification are deferred. Payments and reversals do not change membership dates.
- **Reporting.** Confirm the period-close definitions above before client-facing use, especially the status priority where a member has both expired and future terms and the inclusion of legacy terms in outstanding obligations.
