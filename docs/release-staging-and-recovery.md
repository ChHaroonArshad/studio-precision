# Reproducible staging and recovery validation

Use the release candidate's exact commit and the [seven-file migration manifest](release-runbook.md). Run the database rehearsal in a disposable PostgreSQL 17.12 environment. Use an independently approved Supabase staging project for managed Auth, Data API and email tests.

## Local PostgreSQL 17.12 rehearsal

1. Install or locate a disposable PostgreSQL 17.12 distribution. Verify that its `bin` directory contains `postgres`, `initdb`, `pg_ctl`, `psql`, `createdb`, `pg_dump`, and `pg_restore`. The system that ran the local tests already has a compatible distribution. [PostgreSQL downloads](https://www.postgresql.org/download/)
2. Run the following from the reviewed checkout in PowerShell, using the absolute path to the local binaries. The test creates its own cluster, binds to a random loopback port, clears inherited PostgreSQL connection settings, and uses synthetic records.

   ```powershell
   $env:STUDIO_TEST_POSTGRES_BIN = 'C:\path\to\postgresql-17.12\bin'
   & (Join-Path $env:STUDIO_TEST_POSTGRES_BIN 'postgres.exe') --version
   node --test tests/membership-plans.concurrency.test.mjs
   ```

3. Require a passing run. It applies every tracked SQL migration in filename order under a restricted migrator, checks legacy booking and payment history through the forward migrations, and exercises concurrent attendance, capacity, workout, billing, platform provisioning, invitation acceptance, and operator revocation. It creates a custom-format archive and restores it into `studio_restore_check` in the disposable cluster. The test compares data totals, audit records, RLS and grants and runs an authorized report on the restored database.
4. Run the pgTAP suites in `supabase/tests/database` on a disposable Supabase-compatible instance with pgTAP installed. Older phase tests can require the baseline specified in their phase notes. Include `production_hardening`, `platform_provisioning`, `class_scheduling`, `manual_billing`, `gym_reporting`, `workouts`, and the relevant tenant-policy tests at the current revision. Require zero unexpected failures. Run `npm run lint`, `npm run typecheck`, `npm run build`, and `npm run test:auth`. The integration suite starts a loopback application and Auth fixture.

## Managed staging operations

Use a staging project ref, origin, and credential set approved independently of Gym-Management and production. Review the target written in the change ticket before any setup. Use a fresh or verified Phase 8 staging baseline and configure the API allowlist so `studio_private` stays outside exposed schemas and the extra search path. Record the initial history and apply the approved manifest in order. Verify migration rows and SQL ownership, then exercise the application through authenticated roles.

| Role or lifecycle | Pass evidence |
| --- | --- |
| Gym Admin | Admin A can view and manage its own gym members, classes and financial records. Admin B has no cross-gym access. Recognizing a term creates an obligation with zero receipts. One confirmed payment and one full reversal preserve the original receipt and reconcile to zero net where they occur in the same period. |
| Trainer | A Trainer sees an assigned member and performed workouts. Unassigned members remain inaccessible. Revocation removes access and restoration requires an explicit assignment. |
| Member | A Member sees only their own terms, attendance, billing and workouts. Two Members cannot take the same last seat. Revoking the booked member releases the seat while preserving cancellation history. Restoring that membership leaves the old reservation cancelled. |
| Super Admin | A permitted operator reaches `/platform` at verified `aal2`. A tenant Admin, an operator at `aal1`, and a revoked operator are denied. Bootstrap and gym lifecycle operations create audit events. A suspended synthetic gym denies subsequent tenant operations while a separate gym stays available. |

Confirm ordinary Data API roles cannot call private helpers, bypass scoped report budgets, or update ledger, membership identity, or audit history. Check the sign-in and invite routes, normal empty and error states, desktop and mobile layouts, and keyboard and reduced-motion operation. Use the [invitation QA script](release-operator-and-email.md#staging-email-qa-script) for managed email delivery.

## Managed backup evidence still required

1. Confirm the staging project's backup and point-in-time recovery coverage, the client's recovery time and recovery point targets, and an available separate restore destination. Record a known timestamp and redacted checksums or totals for synthetic ledger entries, reversals, platform audit events, invitations, and tenant membership history.
2. In the approved staging source, use **Database → Backups → Restore to a New Project**, where available, or arrange isolated support-assisted recovery. Review database jobs and outbound integrations before cloning. A physical restore can copy enabled database jobs and Vault data. Use a synthetic staging source with external side effects disabled, and verify the separate destination ref before reconnecting the application. [Restore to a new project](https://supabase.com/docs/guides/platform/clone-project)
3. Compare restored records, role owners, grants, migration history, RLS and Data API exposure. Validate managed Auth accounts, factor and session handling, redirects, and a test invite with the staging sender. Check Storage separately if used. Verify that neither production sending credentials nor live recipients are configured for the restored preview.
4. Record elapsed restore time, oldest and newest expected restored records, any documented recovery gap, and access-denial evidence. Stop if checksums, balances, roles, or Auth behavior differ. Investigate in isolation before approving any cutover. [Supabase backups](https://supabase.com/docs/guides/platform/backups) · [PostgreSQL archive restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

Local PostgreSQL recovery demonstrates schema and synthetic data restoration. Managed Supabase recovery, SMTP delivery, and application behavior against a managed restore require separate evidence.
