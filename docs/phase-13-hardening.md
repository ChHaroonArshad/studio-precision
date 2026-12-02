# Phase 13 hardening and release procedure

## Policy proposed for client approval

- **Class capacity.** Revoking a Member role, changing it to another role, archiving the linked customer, or removing the identity link releases active reservations for upcoming, uncancelled sessions. The lifecycle trigger shares the booking and schedule lock, so concurrent changes cannot leave an ineligible reservation holding the last seat. The original booking, cancellation time, and reason remain available to authorized readers. Completed and in-progress sessions remain historical. Restoring eligibility does not reactivate a reservation. Members must book again if a seat is available.
- **Repeated local times.** The scheduling form offers the earlier or later occurrence when an IANA wall time repeats. PostgreSQL validates the selected occurrence, rejects nonexistent times, and stores the resulting exact UTC instants with the scheduling timezone. A recurring series uses the selected occurrence for each ambiguous endpoint. A session must preserve its wall-clock duration, so sessions crossing an offset change are rejected. Existing timestamps stay fixed.
- **Billing.** A membership term is unbilled until an active Gym Admin explicitly confirms the saved amount in **Unbilled terms**. The same rule applies to newly created terms. Existing ledger entries establish a billing obligation from the first recorded payment date, including receipts later reversed. History with no ledger is unbilled. Confirmation records the signed-in Admin and gym-local date without generating a payment, receipt, or collected revenue. Reports exclude unbilled terms and obligations with recognition dates after the selected period. The client must approve the recognition workflow, correction and write-off policies, and retention before rollout.

## Authorization and reliability review

| Surface | Boundary verified locally |
| --- | --- |
| Gym Admin, settings, attendance, member directory and profiles | Signed session and the requested active tenant membership are checked at the route and database. Direct grants remain column-limited. Tenant, identity, role, and status mutations stay outside ordinary operations. |
| Trainer assignments, exercises and workouts | Roster and progress access follow active assignments and current Trainer membership. Revocation or archival closes trainer assignments. Workout logs are self-only for Members and stored prescriptions remain historical. |
| Member membership, workouts and attendance | Reads derive identity from the signed session and active customer link. Unrelated customer data remains outside the projection. |
| Classes | The tenant fence serializes bookings, capacity changes, and lifecycle release. RLS and function ownership prevent direct booking and cancellation-reason writes. |
| Billing, reconciliation and reports | Composite foreign keys bind payments to a recognized term and tenant. The ledger remains append-only. Full reversals keep the original receipt. CSV remains an authorized aggregate export with formula-protected cells. |
| Platform and tenant suspension | Current private capability grants, verified TOTP, and signed `aal2` protect operator work. Identity binding, invitation expiry, and recoverable database transactions protect the first Admin handoff. Suspension gates subsequent tenant activity through existing policies. Administrative bootstrap and recovery stay private and audited. |

The database budgets are shared across application instances and apply to direct authorized RPC requests. Reports and billing writes each allow 30 calls per actor per minute, platform writes allow 20, and invitation acceptance allows 15. Counters reuse one row per actor and operation. Reports use a POST RPC for transactional accounting. The HTTP CSV endpoint returns 429 with a retry interval when the budget is exhausted. Sign-in, OTP, and MFA continue to use Supabase Auth's provider limits. Validate effective provider limits and staging gateway controls, including IP handling behind the application proxy. [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)

Production builds redirect the mock root workspace to the account page and return 404 for role previews. The production access page provides invitation instructions. Member navigation exposes operating features and omits unfinished panels. Startup validates configured origins and the Supabase publishable key. HTTPS deployments require HTTPS Supabase connectivity. Loopback HTTP is supported for local rehearsal. The error hook emits only framework route categories and an event name. Hosting logs still need redaction and alert routing review before launch.

## Two deployment plans

The approved development project is Gym-Management (`doudsjfajxbpdpnxawkb`). Hosted history was last verified through `20261201000300` on PostgreSQL 17.12. The secure database credential was unavailable for a verified-TLS dry-run in this session.

**Original two-migration dry-run.** Use an isolated detached checkout of `ec6877c`. Only `20261202000100_class_scheduling.sql` and `20261202000200_manual_billing.sql` should appear, in that order. Inspect seed and role scope. This check answers whether the original pair orders cleanly. The original pair still reflects the pre-hardening policy.

**Complete pending plan from the Phase 13 branch.** Rehearse the exact files together before a separately approved deployment.

1. `20261202000100_class_scheduling.sql`
2. `20261202000200_manual_billing.sql`
3. `20261202000300_gym_reporting.sql`
4. `20261202000400_platform_provisioning.sql`
5. `20261202000500_class_lifecycle_and_dst.sql`
6. `20261202000600_explicit_billing_obligations.sql`
7. `20261202000700_operation_budgets.sql`

Deliver the matching app build after database verification. The final migration changes the report RPC from a read-only GET to POST. Verify both manifests using the pinned CLI, verified TLS, exact project reference, and approved secure credential entry. Stop for extra files, history drift, exposure of the private schema, or failed executor checks. Confirm a backup point and pause traffic before the data backfills and foreign-key validation.

## Recovery and restore

Use isolated staging for the release rehearsal. Record PostgreSQL versions, manifest hashes, effective grants, and source checksums. Use a custom-format archive and a separate destination database. Keep owners and grants during restore. Verify table counts and settlement totals, data hashes, Auth and owner dependencies, RLS behavior with ordinary roles, and the application login and invitation flow. Time restoration against the client's recovery targets. Protect backup credentials and archive data with the approved storage policy. [PostgreSQL 17 restore documentation](https://www.postgresql.org/docs/17/app-pgrestore.html)

If a migration fails, stop writes and compare the actual migration history and catalog with the manifest. A failed migration should leave its own transaction unapplied. Earlier migrations in the same CLI run may have committed. Preserve evidence and choose a reviewed forward repair from the observed state. Use restore only into a separate recovery target first, validate it, and plan a separately approved cutover. Do not edit applied migration files or infer success from a partial history.

The automated native rehearsal uses a loopback-only disposable PostgreSQL instance, synthetic booking and billing history, and a separate local restore database. It checks normal report authorization and restored private permissions. Managed Supabase backup/PITR recovery, Auth delivery, and representative load still require staging evidence before launch.
