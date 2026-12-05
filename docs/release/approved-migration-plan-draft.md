# Approved Migration Plan — Draft Only

## Stage 1.2 gate result — STOP

No owner-confirmed staging reference or production reference was provided, and authenticated CLI project listing failed because no access token is configured. Accessible refs were not enumerated. Consequently this remains a local inventory only; do not inspect hosted history or execute a dry-run. No migration is approved or identified as pending.

**State: NOT APPROVED / NOT EXECUTABLE.** Target project is unresolved; hosted migration history is unavailable. No migration is classified as pending and no migration was applied.

## Local ordered inventory

| # | Local version | File | Hosted status |
|---:|---|---|---|
| 1 | 20261127000100 | `20261127000100_tenant_foundation.sql` | Cannot verify |
| 2 | 20261128000100 | `20261128000100_tenant_portal_read_grants.sql` | Cannot verify |
| 3 | 20261128000200 | `20261128000200_member_directory_read_grants.sql` | Cannot verify |
| 4 | 20261128000300 | `20261128000300_member_walk_in_insert_grants.sql` | Cannot verify |
| 5 | 20261128000400 | `20261128000400_member_profile_grants.sql` | Cannot verify |
| 6 | 20261129000100 | `20261129000100_gym_settings.sql` | Cannot verify |
| 7 | 20261129000200 | `20261129000200_membership_plans.sql` | Cannot verify |
| 8 | 20261129000300 | `20261129000300_lock_gym_currency_after_plans.sql` | Cannot verify |
| 9 | 20261129000400 | `20261129000400_membership_assignments.sql` | Cannot verify |
| 10 | 20261129000500 | `20261129000500_member_dashboard_reads.sql` | Cannot verify |
| 11 | 20261201000100 | `20261201000100_attendance.sql` | Cannot verify |
| 12 | 20261201000200 | `20261201000200_trainer_assignments.sql` | Cannot verify |
| 13 | 20261201000300 | `20261201000300_workouts.sql` | Cannot verify |
| 14 | 20261202000100 | `20261202000100_class_scheduling.sql` | Cannot verify |
| 15 | 20261202000200 | `20261202000200_manual_billing.sql` | Cannot verify |
| 16 | 20261202000300 | `20261202000300_gym_reporting.sql` | Cannot verify |
| 17 | 20261202000400 | `20261202000400_platform_provisioning.sql` | Cannot verify |
| 18 | 20261202000500 | `20261202000500_class_lifecycle_and_dst.sql` | Cannot verify |
| 19 | 20261202000600 | `20261202000600_explicit_billing_obligations.sql` | Cannot verify |
| 20 | 20261202000700 | `20261202000700_operation_budgets.sql` | Cannot verify |
| 21 | 20261202000800 | `20261202000800_require_fresh_operator_mfa.sql` | Cannot verify |
| 22 | 20261202000900 | `20261202000900_restrict_recovery_tenant_access.sql` | Cannot verify |
| 23 | 20261202001000 | `20261202001000_online_payments.sql` | Cannot verify |
| 24 | 20261203000100 | `20261203000100_communications.sql` | Cannot verify |
| 25 | 20261203000200 | `20261203000200_nutrition.sql` | Cannot verify |
| 26 | 20261203000300 | `20261203000300_member_progress.sql` | Cannot verify |
| 27 | 20261203000400 | `20261203000400_exercise_media.sql` | Cannot verify |
| 28 | 20261203000500 | `20261203000500_class_waitlists.sql` | Cannot verify |
| 29 | 20261203000600 | `20261203000600_gym_crm.sql` | Cannot verify |
| 30 | 20261203000700 | `20261203000700_retention_insights.sql` | Cannot verify |
| 31 | 20261203000800 | `20261203000800_gym_branding.sql` | Cannot verify |

## Known discrepancy

The old release runbook manifest ends at version `20261202000900`. Nine later local files (rows 23–31) are absent from that manifest. The hosted state of each is unknown. Do not apply these as a batch or call them pending based solely on local presence.

## Gate sequence before a real plan exists

1. **Owner confirmation:** confirm exact isolated staging project ref and separate production ref; clarify whether `doudsjfajxbpdpnxawkb` is safe staging or production.
2. **Authenticated identity:** use secure local Supabase login and project listing; compare project ref, name, dashboard environment and deployment mapping.
3. **Read-only catalog:** capture history and schema/security catalog using verified TLS; confirm actual executor role/privileges and API exposure.
4. **Reconciliation:** classify every remote version and compare definitions. Resolve gaps/drift before planning changes.
5. **Disposable rehearsal:** replay the approved migration chain on isolated PostgreSQL 17.12-compatible infrastructure; run pgTAP and integration tests.
6. **Dry-run:** inspect pinned CLI v3 behavior and run only against owner-confirmed staging. Accept only exact expected plan; preserve sanitized evidence.
7. **Separate deployment approval:** no dry-run is deployment authorization. Obtain explicit approval for exact project, versions, window and recovery plan.

## Prohibited conclusion

This draft has no exact pending list. No hosted migration was applied, and this document does not authorize a future migration push.
