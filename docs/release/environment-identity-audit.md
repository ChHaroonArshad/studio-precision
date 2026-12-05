# Supabase Environment Identity Audit

## Stage 1.2 recheck — 2026-12-05

The owner has not supplied explicit environment references in the Stage 1.2 request. The pinned CLI remains unauthenticated: `supabase projects list --output-format json` returned `AccessTokenRequiredError`. No projects were enumerated. Existing values below remain local metadata/history only; development, staging, and production are **not owner-confirmed**. Stop before hosted database inspection.

| Environment | Project reference | Owner confirmed | Evidence | Status |
|---|---|---|---|---|
| Development | Unknown | No | Local `supabase/config.jsonc` says `studio-precision-dev`; this is a local CLI project ID, not verified hosted identity. | UNVERIFIED |
| Staging | Unknown | No | Linked metadata contains `doudsjfajxbpdpnxawkb`; prior descriptions conflict with its dashboard PRODUCTION label. | STOP — do not inspect hosted DB |
| Production | Unknown | No | No current authenticated project list or owner confirmation. | UNVERIFIED |

**Required owner action:** identify exact development, isolated staging, and production project refs. Confirm that staging is isolated and production is a separate ref. Authenticate locally with `npx supabase login`; do not share the token. Afterward, list projects and compare refs with the owner's explicit map. Until both identity and staging isolation are confirmed, no hosted inspection or dry-run is safe.

**Date:** 2026-12-05 (Asia/Karachi)  
**Result: STOP — intended isolated staging project not positively identified.** No hosted database inspection or migration dry-run was performed.

## Git safety baseline

- Branch: `feature/ui-motion-polish`
- HEAD: `1140c96562134e215d1ef2d10ce2727a82a7d764`
- Existing UI modifications and untracked font assets remain. The prior audit report and `docs/release/` reports are also untracked.
- No files were staged, committed, reset, cleaned, checked out, or pushed.

## Evidence collected

| Evidence | Result | Classification |
|---|---|---|
| `supabase/config.jsonc` | Local CLI project identifier is `studio-precision-dev`; local config lists `public`, disables public signup and anonymous sign-in. | Verified local configuration only; does not identify a hosted environment. |
| `.temp/linked-project.json` | Contains project ref `doudsjfajxbpdpnxawkb`. | Verified local link metadata only; does not prove stage/production purpose. |
| Project-pinned CLI | `supabase` v3.4.0. | Verified locally. |
| `supabase projects list --help` | Read-only project listing supported; requires `projects_read` access. | Verified CLI capability. |
| `supabase projects list --output-format json` | Failed with `AccessTokenRequiredError`; no access token was available. No token was requested or exposed. | Executed, failed safely; no project listing obtained. |
| `docs/release-runbook.md` | Historically identifies Gym-Management/ref and labels a dashboard branch PRODUCTION in prior context; the record is stale and expressly asks for refreshed verification. | Historical claim, not current environment proof. |

No environment variable values were read or printed. Prior reports list variable names only.

## Environment identity table

| Project ref | Display name | Claimed environment | Evidence | Confidence | Owner confirmation needed |
|---|---|---|---|---|---|
| `studio-precision-dev` (local config project ID, not confirmed hosted ref) | N/A | Local development configuration | `supabase/config.jsonc` | High for local config; none for hosted identity | Confirm whether this local project ID maps to any hosted project. |
| `doudsjfajxbpdpnxawkb` | Gym-Management in prior user/release documentation | Described variously as development/testing; dashboard branch was reported as PRODUCTION | `.temp/linked-project.json` and historical docs/user reports; no current project listing | High that local metadata contains this ref; low/insufficient for environment classification | Confirm exact ref, display name, isolated environment purpose, and whether it contains production data. |
| Other accessible projects | Unknown | Unknown | Project listing unavailable due missing Supabase access token | None | Owner must provide the approved project identity through trusted local Supabase login or dashboard confirmation. |

### Required owner confirmation

Before any hosted database inspection, the owner must confirm the **exact project ref** designated as isolated staging/test and attest that it is safe for read-only catalog inspection. Also confirm the separate production ref and how staging is isolated. Do not use a display name, branch label, or linked metadata alone.

After confirmation, project listing can be retried through the normal local `supabase login` flow. No token should be pasted into chat or written to project files.

## Local migration inventory

There are 31 local migrations; latest is `20261203000800_gym_branding.sql`. The exact filenames and order are in [migration-reconciliation.md](migration-reconciliation.md). The release runbook's prior nine-file manifest ends at `20261202000900`; nine later local files are omitted. This discrepancy does not establish hosted pending status.

## Stop decision

Project identity is not proven and authenticated project listing is unavailable. Per the task's stop rule, no hosted catalog query, database connection, CLI dry-run, or write was attempted. No migration was applied.
