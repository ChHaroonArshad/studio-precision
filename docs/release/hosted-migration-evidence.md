# Hosted Migration Evidence

## Stage 1.2 authentication check — 2026-12-05

Ran the project-pinned CLI `supabase projects list --output-format json` (CLI 3.4.0). It returned `AccessTokenRequiredError`; therefore accessible project references: **none enumerated**. No token was read or requested in chat. No database connection or query was attempted. Since owner-confirmed staging identity is also absent, the required stop condition applies.

**Status: CANNOT VERIFY — hosted project identity and authenticated read-only access are unavailable.** This document records no hosted catalog results.

## Safe local evidence

- Project-pinned Supabase CLI: **3.4.0**.
- `supabase projects list --help` confirms the CLI supports listing accessible projects, requiring `projects_read`.
- `supabase projects list --output-format json` returned `AccessTokenRequiredError`. This was read-only and did not make a database connection.
- Local migration files: **31**, from `20261127000100_tenant_foundation.sql` through `20261203000800_gym_branding.sql`.
- Local link metadata contains ref `doudsjfajxbpdpnxawkb`; it is not proof of environment purpose.

## Hosted migration classification

| Classification | Versions |
|---|---|
| Verified applied | None verified in this task. |
| Verified not applied | None verified. |
| Present remotely but missing locally | Cannot verify. |
| Duplicate/inconsistent remote versions | Cannot verify. |
| Cannot verify | All 31 local versions and all remote-only versions. |

The older history through `20261201000300` in `docs/release-runbook.md` is explicitly historical. It is not refreshed evidence and cannot classify any current migration as applied or pending.

## Why hosted inspection stopped

1. No authenticated Supabase project listing was available.
2. The local linked ref has conflicting/ambiguous historical environment descriptions.
3. The request requires stopping if isolated staging cannot be positively identified.

Therefore no SQL catalog query, direct connection, `db pull`, `db push`, or dry-run was run. No hosted object comparison or executor privilege check exists from this task.

## Required evidence after owner confirmation

Once owner confirms the exact isolated staging project ref and trusted CLI login succeeds, collect read-only evidence for:

- Project ref/name/environment from the authenticated project listing and dashboard.
- PostgreSQL version and `supabase_migrations.schema_migrations` version list.
- Public/private schemas, relations, definitions, indexes, constraints, functions/overloads, triggers, RLS enabled/forced flags and policies.
- Effective grants, role membership, function EXECUTE grants, and actual migration executor identity/privileges.
- Data API exposed schemas and extra search path; Storage buckets and policies; relevant Auth settings.

Compare that catalog with the exact reviewed Git commit and all local migration files. Record each version as applied, absent, remote-only, inconsistent, or unverifiable. Then inspect CLI dry-run semantics and execute only a verified non-applying plan for the owner-confirmed isolated staging target. Do not treat dry-run output as authorization to deploy.
