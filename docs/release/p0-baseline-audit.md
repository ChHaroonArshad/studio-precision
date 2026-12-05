# P0 Release Baseline & Database Security Audit

**Audit date:** 2026-12-05 (Asia/Karachi)  
**Mode:** Read-only repository inspection. No source, SQL, environment, deployment, hosted database, or Git history changes.  
**Verdict: NO-GO for migration or production release.** The correct hosted environment and its migration history cannot be proven from local metadata. The local release manifest is stale by nine files. No live catalog access was performed in this audit.

## Executive verdict

The project is a broad multi-tenant Next.js/Supabase SaaS with significant local implementation and test coverage. Static review shows deliberate tenant keys, RLS, private helper schemas, narrow grants, and server-side role checks across major operational areas. This is useful evidence, but it is not a current hosted security attestation. The current target environment, effective grants, migration executor, role memberships, API exposure, storage state, and migration convergence remain unverified.

### P0 findings

- **P0-01 — Environment identity unresolved.** `supabase/config.jsonc` says local project id `studio-precision-dev`; `.temp/linked-project.json` identifies `doudsjfajxbpdpnxawkb`; prior context labels the hosted project Gym-Management and its dashboard branch PRODUCTION while describing it as a test project. These do not prove staging versus production separation.
- **P0-02 — Hosted migration history unavailable.** The runbook’s last recorded history is through `20261201000300`; it is historical. No credential-safe read-only hosted catalog session or fresh verified-TLS CLI dry-run was executed.
- **P0-03 — Manifest drift.** `docs/release-runbook.md` lists nine migrations ending `20261202000900`; local tree has nine additional files: `20261202001000_online_payments.sql` and eight `20261203` files.

These are release blockers due to missing verified evidence, not demonstrated hosted defects.

## Git baseline

- Branch `feature/ui-motion-polish`; HEAD `1140c96562134e215d1ef2d10ce2727a82a7d764` (`docs(demo): freeze supervised senior walkthrough`).
- No staged files.
- Existing modified files: admin membership-plans page, root layout, admin attendance, members table, plan forms, reveal component, motion-surface component.
- Existing untracked `src/assets/` contains font assets. Existing untracked `docs/project-current-state-audit.md` is a prior audit report. This audit added only the four requested reports plus this file.
- No checkout, stage, commit, reset, cleanup, or push occurred.

## Environment identity and configuration

- Local Supabase CLI project identifier: `studio-precision-dev` (`supabase/config.jsonc`). Local config disables public signup and anonymous sign-in, and lists `public` as API schema.
- Linked metadata names ref `doudsjfajxbpdpnxawkb`. Metadata alone is not proof of the deployed environment's purpose.
- Environment variable names were inspected, values were not. `.env.local` remains ignored; no value is included here.
- **Cannot verify:** which project is staging, which is production, production domain mapping, hosted branch purpose, actual linked CLI auth identity, or whether environments are isolated.
- Owner must provide/confirm an environment map using project refs and deployment targets through trusted dashboard access. Do not identify production from display name alone.

## Migration inventory summary

There are **31 local migration files**, listed individually in [migration-reconciliation.md](migration-reconciliation.md). They cover tenant foundation through gym branding. No separate migration role/seed files were identified in the checkout. A filename inventory cannot prove SQL will succeed on a fresh hosted database or that a migration was applied.

Runbook history and PG17.12/catalog details are historical observations, not current evidence. Full per-file static feature summary and migration status are in the reconciliation document. **Every hosted version is marked CANNOT VERIFY.** No local file is labeled pending merely because it exists.

## Hosted/local comparison

| Check | Result | Evidence |
|---|---|---|
| Hosted project identity | CANNOT VERIFY | Local metadata and prior user-provided names conflict in environment labeling; no current authenticated catalog session. |
| Hosted migration history | CANNOT VERIFY | `docs/release-runbook.md` has an older observation only. |
| Hosted schema, constraints and indexes | CANNOT VERIFY | No current read-only hosted catalog query. |
| Hosted functions, triggers, overload grants | CANNOT VERIFY | No current hosted catalog query. |
| Hosted RLS enabled/forced, policies | CANNOT VERIFY | No current hosted catalog query. |
| Hosted roles, effective grants and executor | CANNOT VERIFY | No current executor inspection. |
| API exposed schemas / extra search path | CANNOT VERIFY | Historical setting is not refreshed. |
| Storage bucket/policies | CANNOT VERIFY | Local SQL conditionally adds policies if `storage.objects` exists; bucket state is unknown. |
| Auth settings | CANNOT VERIFY | Local config is not hosted config. |

No hosted SQL, write, migration command, or access probe was performed.

## Security findings

- **PASS STATIC:** local tenant schema and policies use gym-scoped relationships, composite constraints in relevant flows, private authorization helpers, constrained SECURITY DEFINER patterns, and narrow grants. Examples include `20261127000100_tenant_foundation.sql`, `20261129000100_gym_settings.sql`, `20261201000100_attendance.sql`, `20261201000200_trainer_assignments.sql`, and later workout/class/billing migrations.
- **PASS STATIC:** protected routes and Server Actions implement server-side auth/role checks; ordinary user operations use session clients. Static code review is not runtime enforcement proof.
- **UNVERIFIED:** all effective privileges, helper ownership and overload EXECUTE rights in the hosted database; every RLS policy combination; service-role handling in deployment; private schema exposure; storage object policy and cross-gym access.
- **UNVERIFIED:** the ten attack cases requested in the security matrix were not executed against a disposable database in this audit.
- **No confirmed exploit/defect demonstrated in this audit.** Absence of a demonstrated defect must not be read as a pass for hosted security.

## Business data integrity

Local schema/code covers immutable membership snapshots, calendar-date terms, unique attendance by gym-local day, trainer assignment history, workout prescription snapshots/logs, class capacity/waitlist operations, and append-oriented manual financial entries/reversals. These designs need full DB tests and target-version replay for release assurance. No live hosted records were read or modified.

Potentially high impact gaps are **evidence gaps**: no current run of PostgreSQL/pgTAP or concurrency tests, no current hosted comparison, and no fresh end-to-end financial/class lifecycle test. No new data-integrity defect was proven by this read-only pass.

## Database test evidence

`supabase/tests/database/` contains 27 pgTAP SQL files. Repository notes contain historical, different checkpoint totals (981 assertions across 18 suites in `docs/quality-audit.md`; 530 per PG17.5/19 in `docs/release-runbook.md`; an 11-check PG17.12 native rehearsal). These are not interchangeable/current counts. No disposable PostgreSQL server, Docker or `psql` was available for execution during this audit. Actual current DB test count executed: **0**.

## Production security configuration

`next.config.ts` configures nosniff, frame denial, same-origin referrer, a restricted Permissions Policy, and CSP directives `base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'`. The app CSP does not specify `default-src` or `script-src`; this is a confirmed hardening gap, not proof of an exploitable injection. Do not add a CSP blindly: derive allowed Next.js script/style, Supabase connect, image/media, and payment origins; test preview and production builds, Auth, PWA, and media before enforcement.

Rate limiting, production error monitoring, live Auth MFA configuration, secret rotation, backup recovery, SMTP and scheduled execution were not independently verified. See [production-blockers.md](production-blockers.md).

## Audit-run evidence

The previous repository audit (same source baseline) ran lint, strict typecheck, production build with a process-only local `APP_ORIGIN`, and 33 selected unit tests across 10 files. Those results are recorded in `docs/project-current-state-audit.md`; they were not rerun for this pass. No hosted/database test was run. See [release-evidence.md](release-evidence.md) for exact scope.

## Recommended next steps

1. Project owner confirms a signed environment map: local, isolated staging and production refs/domains, with separate credentials and deployment targets.
2. From a trusted machine/session, refresh read-only hosted identity, version/history/catalog/grants/exposure evidence. Verify TLS and actual executor identity before CLI dry-run.
3. Reconcile every migration and dependency, then rehearse the complete ordered set on disposable PostgreSQL 17.12-compatible staging.
4. Run the full pgTAP, integration and role-isolation suites on that disposable release candidate; do not use production for destructive tests.
5. Close CSP, backups/restore, email/jobs, Storage, operator/MFA and financial acceptance blockers before any production approval.

See [security-test-matrix.md](security-test-matrix.md) and [production-blockers.md](production-blockers.md). Safe to proceed to **read-only evidence gathering and disposable rehearsal**; not safe to proceed to hosted migration or production release.
