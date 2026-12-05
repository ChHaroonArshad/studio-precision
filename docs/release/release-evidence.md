# Release Evidence Ledger

**Audit baseline:** branch `feature/ui-motion-polish`, HEAD `1140c96562134e215d1ef2d10ce2727a82a7d764`. Existing uncommitted source/font work was preserved. No staged changes or Git history changes.

## Commands executed in this audit

| Command/check | Environment | Result |
|---|---|---|
| `git status --short`, branch, HEAD, recent log | Local repository | Completed; baseline recorded in `p0-baseline-audit.md`. |
| Enumerate `supabase/migrations/*.sql` | Local repository | 31 files. |
| Inspect `docs/release-runbook.md`, `supabase/config.jsonc`, `next.config.ts` | Local files | Completed; runbook manifest drift and CSP findings recorded. |
| Static `rg` scan for SQL tables/functions/triggers/policies/grants/storage/extensions | Local migrations | Completed as pattern search, not full SQL parser or execution. |
| Prior audit `npm run lint` | Local checkout, same source baseline | PASS, recorded in `docs/project-current-state-audit.md`; not rerun in this follow-up. |
| Prior audit `npm run typecheck` | Local checkout, same source baseline | PASS; not rerun here. |
| Prior audit production build with process-only `APP_ORIGIN=http://127.0.0.1:3074` | Local checkout | PASS, 39 routes/pages; not rerun here. |
| Prior selected unit suites | Local checkout | PASS, 33 tests in 10 files; not rerun here. |
| Hosted SQL / CLI dry-run | None | NOT RUN; no verified authenticated read-only DB session established. |
| PostgreSQL/pgTAP | None | NOT RUN; no disposable DB runtime available. |

## Historical evidence (not current-run evidence)

- `docs/quality-audit.md`: historical 981 assertions per PG17.5/PG19 across 18 suites.
- `docs/release-runbook.md`: different checkpoint, 530 assertions per PG17.5/19 and 11 native PG17.12 checks; records incomplete full integration attempt and requirements for uninterrupted run.
- Prior demo notes explicitly label payment settlement/refund/receipt browser verification incomplete, and archive restore, native PWA install, and native Storage unverified.

These figures refer to different checkpoints. They are not additive and not a fresh release result.

## Not executed and why

- Hosted catalog, migration history, role/grant and API exposure: read-only credentials/TLS session were not established and environment identity is unresolved.
- CLI dry-run: prohibited until target identity and trusted connection are verified; no plan is inferred from local files.
- DB destructive/security tests: no disposable PostgreSQL instance available; hosted systems are not test targets.
- Browser role/E2E and screenshots: not run in this audit.
- Storage, email, scheduled jobs, live payments, backup/restore: external systems not exercised.

## Evidence integrity

No secrets or environment variable values are recorded. No hosted write, migration, test fixture, or deployment occurred. This ledger contains no fabricated results. The audit report files are documentation-only new untracked artifacts; they have not been staged or committed.
