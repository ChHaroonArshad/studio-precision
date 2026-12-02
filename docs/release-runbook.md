# Studio Precision release runbook

**Release status: NO-GO.** This runbook describes approval gates. The current work authorizes read-only hosted verification and disposable rehearsal.

## Reviewed database manifest

The original seven-file migration tree is anchored at `2a39c14dc08e0fe6ee2be0c60f1d976102c5fa28`. Use the independent audit checkpoint for review of both subsequent security migrations. The authorized read-only target is **Gym-Management** (`doudsjfajxbpdpnxawkb`). The release preflight observed PostgreSQL 17.12, history through `20261201000300`, `public` and `graphql_public` exposed, and `public` and `extensions` in the extra search path. Refresh that evidence before approval.

| Order | Pending migration |
| --- | --- |
| 1 | `20261202000100_class_scheduling.sql` |
| 2 | `20261202000200_manual_billing.sql` |
| 3 | `20261202000300_gym_reporting.sql` |
| 4 | `20261202000400_platform_provisioning.sql` |
| 5 | `20261202000500_class_lifecycle_and_dst.sql` |
| 6 | `20261202000600_explicit_billing_obligations.sql` |
| 7 | `20261202000700_operation_budgets.sql` |
| 8 | `20261202000800_require_fresh_operator_mfa.sql` |
| 9 | `20261202000900_restrict_recovery_tenant_access.sql` |

The read-only catalog and checkpoint comparison confirmed the first seven files at release preparation. The two security migrations require review and a fresh dry-run. The checkout contains no separate seed or role files. **The verified-TLS CLI dry-run remains pending because the database credential was unavailable.**

### Verify the dry-run in the release window

Use an isolated checkout of the migration anchor and the repo-pinned CLI. Record Git blob identities for the migration files. Confirm the project in the Dashboard and verify the exact session pooler hostname, database and project-qualified logon against the approved configuration. Load the trusted certificate chain and set `PGSSLMODE=verify-full` and `PGSSLROOTCERT` in the secure local process. Use the existing local secure password prompt. The wrapper may supply `SUPABASE_DB_PASSWORD` to its child process in memory. Clear it when the process exits. Keep passwords and download credentials out of command arguments, transcripts, environment files, project files, and chat.

Verify the authenticated database connection with hostname and certificate validation enabled before invoking the CLI. In a read-only transaction, confirm the actual executor, migration history, and the necessary schema, role, and managed Auth column permissions. Reject an automatic login role or an unverified connection path. After the checks pass, the reviewed dry-run command for this target is:

```powershell
npx.cmd --no-install supabase db push --remote=doudsjfajxbpdpnxawkb --skip-vault --dry-run --output-format=json
```

Accept only a dry-run response for the expected ref and name with the nine approved files above in order and empty roles and seed arrays, if the hosted baseline is unchanged. Use the verified local wrapper so only sanitized plan results are recorded. Keep the dry-run flags and reject scope expansion, unexpected history, or TLS errors. [Supabase CLI target selection](https://supabase.com/docs/guides/local-development/local-and-hosted-projects)

## Go/no-go checklist

Every stage requires a named owner, recorded result, and evidence. Complete staging restore and client policy decisions before approving cloud deployment. Approve the production ref separately from Gym-Management. Follow the no-go condition if evidence is missing.

| Stage | Pass criteria | Stop condition and recovery |
| --- | --- | --- |
| 1. Migration approval | Approver signs the exact target, nine-file manifest, reviewed code revision, maintenance window, and recovery owner. The source has a known backup point. | If target, history, scope, or approvals differ, stop. Reconcile history and obtain a fresh approval for the exact manifest. |
| 2. Verified dry-run | Authenticated TLS, expected executor and nine files in order. No seed or separate role work. | Stop on credentials, certificate, executor, or plan mismatch. Fix the connection or review the changed scope and rerun read-only checks. |
| 3. Controlled cloud deployment | Separate write approval is recorded. Pause app writes, apply only the approved manifest, verify versions, and stage the compatible app build. Keep traffic paused through backfill and schema checks. | Stop at any SQL, privilege, or history error. Record the applied prefix. Preserve logs, keep writes paused, and prepare reviewed forward recovery. Never use migration repair or reset as a shortcut. |
| 4. Post-deployment security | Expected constraints, RLS, owners, narrow grants, exposed schemas and approved public RPCs. No private Data API access. Signed-out, wrong-role, cross-gym, revoked, and suspended cases deny. | Stop activation on a boundary failure. Disable affected traffic and review a corrective migration or isolated recovery. Verify both authorized and denied requests again. |
| 5. Synthetic end-to-end QA | Approved fixtures run Gym Admin attendance, classes, billing/reversal and reports, Trainer workout review, Member self-service, and platform lifecycle checks. Report CSV and history reconcile. | Stop on any unexpected write or incorrect result. Preserve the fixture and investigate the last successful operation. Retry only when the intended state is known. |
| 6. Operator bootstrap | Custodians approve the permanent identity and capability set. Verified TOTP, exact grant and bootstrap audit event are recorded. | Stop on ambiguity or unexpected privileges. Inspect the grant and revoke access through the audited private operation if necessary. Follow the [operator procedure](release-operator-and-email.md). |
| 7. MFA verification | Tenant Admin and platform operator at `aal1` are denied. A fresh verified `aal2` session grants only approved operations. Revocation works on the next request. | Revoke the platform grant on unexpected access. Finish Auth session and factor recovery before a new grant. |
| 8. Invitation email | The isolated staging sender and controlled mailbox pass delivery, wrong-user denial, acceptance, expiry, cancellation and replay. The expected app and Auth event counts reconcile. | Stop on wrong target, recipient, or activation. Disable the failing delivery path and review Auth account and invitation state before reissue. Use the [email QA script](release-operator-and-email.md#staging-email-qa-script). |
| 9. Staging restore | A separate restore destination passed record totals, audit, Auth, and grant checks within agreed recovery targets. | Keep the source protected. Investigate any discrepancy in the isolated recovery project and repeat before signing off. [Staging and recovery procedure](release-staging-and-recovery.md) |
| 10. Client acceptance | Client signs policy decisions and accepts the exact role workflows and support ownership. | Keep launch closed until open decisions are resolved. [Client decision sheet](release-policy-decisions.md) |
| 11. Vercel release and monitoring | Production env values point to the separately approved project. HTTPS app origin and Auth redirects match the production domain. Review a protected preview, confirm production build and rollout approval, then direct domain traffic. Confirm sign-in, scope, health, and redacted logs. Monitor error rates, latency, auth failures, and database load through the agreed observation window. | If the app fails, pause promotion or restore the prior **schema-compatible** deployment. Vercel rollback changes the app deployment only. Keep database recovery separate and restore only into an approved recovery target. [Vercel environments](https://vercel.com/docs/environment-variables) · [Promotion](https://vercel.com/docs/deployments/promote-preview-to-production) · [Rollback](https://vercel.com/docs/instant-rollback) |

For Vercel, keep Preview values isolated from Production, including `APP_ORIGIN`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Confirm Git auto-deploy behavior before pushing or merging and use a reviewed deployment tied to the approved commit. Never put privileged credentials in public environment variables or in log evidence. Protect the staging preview and capture only route/status, correlation identifiers, and aggregate timings.

## Release-candidate review

The results below are from the release preparation checkpoint. The [independent quality audit](quality-audit.md) records the newer integrated verification and tenant recovery-session changes. The [application security audit](security-audit.md) records the operator MFA migration.

- App routes, session checks, gym role gates, trainer and member scope, suspension, invitation identity binding, financial reversals, exports, and SQL grants were reviewed against the existing security tests and disposable rehearsal.
- Removed production links to the development dashboard from the auth shell. Unexpected workspace errors now show a keyboard-accessible generic fallback with retry. Normal loading and expected-denial states continue to use their existing route-specific interfaces.
- ESLint, strict TypeScript, the isolated production build, and eight unit tests passed. Chrome verified four authenticated role views, the production sign-in and preview gates, keyboard retry, reduced motion, and layouts at 1440×900, 390×844, and 720×450 using synthetic loopback fixtures.
- pgTAP passed 530 assertions each on PostgreSQL 17.5 and 19.0. The native PostgreSQL 17.12 replay, concurrency, and archive restore suite passed all 11 checks. A fresh database was restored from the archive and passed financial, audit and access comparisons.
- All 47 integration scenarios passed across a full-suite attempt and a focused attendance rerun. The full attempt passed 46 scenarios before the local server connection dropped during the last one. Both attendance scenarios later passed on a fresh fixture with the same assertions. Require an uninterrupted full run on the release runner before sign-off.
- Launch requires a verified CLI dry-run, the uninterrupted integration run, managed staging recovery, live SMTP and operator enrollment rehearsals, client sign-off, explicit cloud and Vercel authorization, and production monitoring configuration. The local rehearsal cannot supply that managed evidence.
