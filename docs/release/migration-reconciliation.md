# Migration Reconciliation

**Local count:** 31 SQL migration files.  
**Hosted statuses:** all **CANNOT VERIFY** in this audit. A local file does not establish pending state. The runbook contains older hosted history through `20261201000300` and is explicitly stale relative to the local tree.

| # | Migration | Purpose / scope (filename and static inspection) | Hosted status |
|---:|---|---|---|
| 1 | `20261127000100_tenant_foundation.sql` | gyms, profiles, gym memberships, members; tenant constraints, helper/RLS foundation | CANNOT VERIFY |
| 2 | `20261128000100_tenant_portal_read_grants.sql` | narrow portal role-resolution read grants | CANNOT VERIFY |
| 3 | `20261128000200_member_directory_read_grants.sql` | narrow member directory reads | CANNOT VERIFY |
| 4 | `20261128000300_member_walk_in_insert_grants.sql` | limited walk-in member insert | CANNOT VERIFY |
| 5 | `20261128000400_member_profile_grants.sql` | member profile read/name update grants | CANNOT VERIFY |
| 6 | `20261129000100_gym_settings.sql` | gym settings, atomic write operation, settings authorization | CANNOT VERIFY |
| 7 | `20261129000200_membership_plans.sql` | tenant plans, constraints and plan operations | CANNOT VERIFY |
| 8 | `20261129000300_lock_gym_currency_after_plans.sql` | currency immutability after plans exist | CANNOT VERIFY |
| 9 | `20261129000400_membership_assignments.sql` | immutable membership terms and renewals | CANNOT VERIFY |
| 10 | `20261129000500_member_dashboard_reads.sql` | member self-read authorization | CANNOT VERIFY |
| 11 | `20261201000100_attendance.sql` | tenant attendance, daily uniqueness and authorized operations | CANNOT VERIFY |
| 12 | `20261201000200_trainer_assignments.sql` | trainer-member assignment lifecycle and access fences | CANNOT VERIFY |
| 13 | `20261201000300_workouts.sql` | exercises, templates, workout assignment/log foundations | CANNOT VERIFY |
| 14 | `20261202000100_class_scheduling.sql` | class types/sessions/bookings | CANNOT VERIFY |
| 15 | `20261202000200_manual_billing.sql` | manual payment ledger and billing operations | CANNOT VERIFY |
| 16 | `20261202000300_gym_reporting.sql` | tenant reporting/query operations | CANNOT VERIFY |
| 17 | `20261202000400_platform_provisioning.sql` | platform provisioning/invitation foundations | CANNOT VERIFY |
| 18 | `20261202000500_class_lifecycle_and_dst.sql` | class lifecycle and DST-aware behavior | CANNOT VERIFY |
| 19 | `20261202000600_explicit_billing_obligations.sql` | explicit obligation accounting | CANNOT VERIFY |
| 20 | `20261202000700_operation_budgets.sql` | bounded/authorized operation budgets | CANNOT VERIFY |
| 21 | `20261202000800_require_fresh_operator_mfa.sql` | fresh MFA requirement for operator actions | CANNOT VERIFY |
| 22 | `20261202000900_restrict_recovery_tenant_access.sql` | recovery-session tenant access restriction | CANNOT VERIFY |
| 23 | `20261202001000_online_payments.sql` | online payment protocol/transaction foundation | CANNOT VERIFY |
| 24 | `20261203000100_communications.sql` | communications preferences/events/delivery foundations | CANNOT VERIFY |
| 25 | `20261203000200_nutrition.sql` | nutrition plans, assignments and records | CANNOT VERIFY |
| 26 | `20261203000300_member_progress.sql` | progress records, revisions and sharing | CANNOT VERIFY |
| 27 | `20261203000400_exercise_media.sql` | exercise media linkage and conditional Storage policies | CANNOT VERIFY |
| 28 | `20261203000500_class_waitlists.sql` | class waitlist/offer lifecycle | CANNOT VERIFY |
| 29 | `20261203000600_gym_crm.sql` | CRM leads, trials, referrals and activity | CANNOT VERIFY |
| 30 | `20261203000700_retention_insights.sql` | retention insight foundations | CANNOT VERIFY |
| 31 | `20261203000800_gym_branding.sql` | tenant branding and activity | CANNOT VERIFY |

## Ordering and manifest discrepancy

Filenames are lexically ordered by unique 14-digit timestamps; no duplicate timestamp was found. The release runbook lists migrations 14–22 (nine files ending `20261202000900`) as its reviewed manifest and records older history through `20261201000300`. Local files 23–31 are **nine further local files absent from that manifest**. This is a manifest discrepancy, not proof those files are pending or unapplied.

## Fresh-database and dependency review limits

No disposable PostgreSQL server was available, so no complete clean-database replay was executed. Static inspection found optional/managed Supabase dependencies, including `auth` schema references and conditional `storage.objects` policy creation in `20261203000400_exercise_media.sql`. Compatibility with the exact hosted executor, extension state, ownership and managed schemas cannot be concluded from local SQL alone. Idempotency is migration-specific; the migration history mechanism expects ordered one-time application and should not be treated as generally rerunnable.

## Status definitions

- **Verified applied:** no migration qualifies in this audit.
- **Verified pending:** no migration qualifies in this audit.
- **Drift detected:** runbook manifest omits nine local migrations; hosted schema drift itself is not established.
- **Cannot verify:** all 31 hosted application statuses and hosted object comparisons.

## Required reconciliation procedure

Use the exact owner-approved project ref and a verified-TLS, read-only database session to export migration history and catalog metadata. Compare version list and object definitions to the reviewed commit. Then run the pinned CLI dry-run; accept only an explicitly approved exact plan. Rehearse that plan on a disposable PostgreSQL 17.12-compatible database first. Do not use `db reset`, migration repair, or deployment as a discovery mechanism.
