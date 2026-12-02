# Independent principal engineer audit

The review started on the clean `feature/tenant-foundation` checkpoint `24b7b7b3a3016aae395ed8fd718acdf343211c9b`. The branch had 21 migrations before the audit. The reviewed change set adds one forward-only migration. The current [feature inventory](feature-inventory.md), [authorization matrix](security-matrix.md), [visual audit](ui-audit.md), [local walkthrough](senior-demo-guide.md), and [prioritized backlog](quality-backlog.md) are part of this review.

**Decision.** The local synthetic walkthrough is ready to present. Cloud production remains NO-GO pending the managed evidence and approvals below.

## Findings

| Priority and severity | Status | Evidence and root cause | Correction and regression |
| --- | --- | --- | --- |
| P1 High — recovery session tenant scope | Verified and fixed locally | `src/lib/auth/session.ts:27` recognizes password recovery and routes it away from tenant pages. `supabase/migrations/20261129000500_member_dashboard_reads.sql:7` originally used the same authenticated subject for tenant access without checking its recovery purpose. This is an app/database authorization mismatch. Managed JWT issuance and transport were outside the local exercise. | `supabase/migrations/20261202000900_restrict_recovery_tenant_access.sql:4` preserves the helper ACL and owner. It rejects both recovery AMR encodings and malformed AMR. `supabase/tests/database/production_hardening.test.sql:115` verified denial for roster, reports and billing, with continued access for an ordinary session. |
| P2 Medium — control identification and assistive interaction | Verified skip-link gap fixed. Control-border contrast pending. | `src/components/portal/portal-shell.tsx:16` is shared by operational pages and lacked the keyboard bypass present in the dashboard shell. The strong border token on the raised surface measured 1.84:1. Where that border alone identifies a control, WCAG non-text contrast requires further work. | The new first keyboard stop targets a focusable main landmark. The integration check and real Chrome Tab/Enter check passed. Targeted control styling and a full assistive-technology audit are in the [visual audit](ui-audit.md). |
| P2 Low — full-suite reliability | Verified for this invocation | Earlier release preparation needed batches after a local fixture disconnect. `tests/auth.integration.test.mjs:1209` starts a real dev server for the full suite. The updated harness records premature process exit, and the final audit invocation used bounded Node memory and fewer worker threads. The precise cause of the earlier disconnect was unproven. | One complete uninterrupted invocation passed all 47 scenarios. The fixture import guard lets the demo reuse synthetic state without running the suite. |
| P1 High — managed Auth throttling and ingress | Not verified | `src/app/(auth)/actions.ts:26,31,50` delegates to the provider and handles a rate-limit response. `src/app/(portal)/platform/actions.ts:120,139` handles verification throttles. Hosted Auth, client IP attribution, anti-credential-stuffing controls and managed MFA were outside this run. | Local login throttle feedback and database operation budgets were verified. Confirm direct provider and application ingress behavior in isolated managed staging. |

No new Critical defect was confirmed. The previous Windows `cross-spawn` advisory remains patched at the reviewed dependency version. The repeat npm audit reported zero advisories in the locked tree.

## Required security classes

The review used OWASP ASVS 5.0 for control expectations and WSTG 4.2 for auth, authorization, session, validation and configuration evidence. Local application assertions, ordinary role requests and real SQL permission tests were the evidence sources. [OWASP ASVS](https://asvs.owasp.org/) · [OWASP WSTG](https://owasp.org/projects/web-security-testing-guide) · [Next.js data security](https://nextjs.org/docs/app/guides/data-security) · [Supabase Auth architecture](https://supabase.com/docs/guides/auth/architecture)

| # | Control area | Status and evidence |
| --- | --- | --- |
| 1 | Admin authorization | Verified locally. `src/lib/auth/gym-access.ts:77`, `src/lib/platform/access.ts:20` and direct role tests guard Admin pages, report exports and mutations. Platform capability and fresh MFA are separately required. |
| 2 | IDOR and tenant boundaries | Verified for representative resources. `supabase/tests/database/principal_isolation.test.sql:71` includes populated peer and cross-gym receipts, workouts, terms and booking rosters. The independent statements check both positive and denied access. The full suite covers named route and action variants. |
| 3 | Browser API secrets | Verified locally. The public config validates a publishable key at `src/lib/supabase/env.ts:17`. SSR cookies use HttpOnly and secure transport in production at `src/lib/supabase/session-client.ts:7`. The synthetic production artifact and source scan are summarized below. |
| 4 | Client-controlled pricing | Verified locally. `supabase/migrations/20261202000700_operation_budgets.sql:80,95,103` obtains immutable pricing, checks outstanding balance, deduplicates retries, and derives reversal amounts. SQL amount bounds, rollback and native contention passed. |
| 5 | Negative and invalid quantities | Commerce quantities are not applicable. Workout sets, repetitions, rest and class capacities have server and SQL bounds. See `supabase/migrations/20261201000300_workouts.sql:32` and `supabase/migrations/20261202000100_class_scheduling.sql:8`. |
| 6 | Payment webhooks | Not applicable. `src/app/(portal)/gyms/[gymId]/[portal]/billing/actions.ts:37` implements offline cash or bank-transfer recording, with no gateway or webhook routes. |
| 7 | Coupon replay | Not applicable. There are no coupon, discount or redemption entities in the routes, plan catalogue or migrations. `supabase/migrations/20261129000200_membership_plans.sql:1` defines the relevant plan record. |
| 8 | Self-promotion | Verified locally. `src/lib/auth/require-user.ts:30` uses Auth metadata for display. Direct role writes, forged metadata and replay are denied in RLS, authorization and invitation cases. `supabase/tests/database/platform_provisioning.test.sql:61` covers direct platform grants. |
| 9 | Login and MFA throttling | Local response and RPC budgets verified. Managed end-to-end enforcement remains unverified. See the finding above and `supabase/migrations/20261202000700_operation_budgets.sql:22`. |
| 10 | Prompt injection | Not applicable. The route, dependency and data pipeline inventory found no model or agent features. |
| 11 | Stored, reflected and DOM XSS | Reviewed JSX text, URL sinks and HTML rendering. Ordinary stored/reflected text tests pass at `tests/auth.integration.test.mjs:2058`. Exercise links are assembled from allowlisted IDs. A script-restricting CSP and full production DOM matrix remain pending. |
| 12 | Uploads and unsafe filenames | Not applicable to this application. `src/lib/workouts/model.ts:16` and `supabase/migrations/20261201000300_workouts.sql:9` allow a bundled image and validated HTTPS YouTube reference, with no arbitrary fetch or uploads. Managed Storage configuration remains unverified. |
| 13 | Secrets in Git | Tracked files, reachable Git text blobs, staged additions, ignored local environment and the synthetic build were pattern-scanned without exposing values. No candidate indicated rotation. Production logs and credential stores remain out of scope. |
| 14 | SQL injection | Source review and defensive equality/search assertions verified literal quoted PostgREST search at `src/lib/members/directory.ts:9`. Inspected RPC parameters are typed. The dynamic DDL uses fixed catalog entries and quoted owner identifiers at `supabase/migrations/20261202000400_platform_provisioning.sql:446`. |

### Cross-cutting review

- **CSRF, hijacking, recovery.** Next.js Server Actions keep the default origin boundary. Session cookies are SameSite=Lax and HttpOnly. Auth recovery verifies PKCE and signed purpose. The new SQL guard covers tenant rights. Managed edge header trust, distributed throttling, session revocation, and factor custody still require staging evidence.
- **Supply chain, external content, unsafe configuration.** The locked tree produced zero npm advisories. Exercise media cannot redirect server fetches to arbitrary URLs. Production hides preview routes. Client source-map and credential checks used a synthetic build. Browser and framework logs have distinct access and redaction requirements.
- **Resource use.** Database budgets bound report, financial and platform RPC operations. Class recurrence, searches and paginated list inputs have explicit bounds. Heavy-tenant cardinalities, connection exhaustion, report limit behavior at load, and public Auth edge throttling remain unverified.
- **No online charges, uploads, AI agents or tool access.** The feature inventory documents the absent surfaces and avoids assigning them vulnerability findings.

## Integration and database evidence

- The real Next.js application passed one uninterrupted `npm run test:auth` invocation. Node reported **48 passes**, including the parent wrapper and **47 scenarios**, in 491.4 seconds. The command used `RAYON_NUM_THREADS=1`, `UV_THREADPOOL_SIZE=2` and `NODE_OPTIONS=--max-old-space-size=1536`. Auth and API responses in this run were synthetic.
- Fresh PostgreSQL 17.5 and 19.0 rehearsals passed **981 assertions per engine across 18 pgTAP suites**. Early suites ran at their migration checkpoints. Later suites used the full chain. The two-gym principal matrix added 21 cases, and the recovery purpose check added seven.
- The final native PostgreSQL 17.12 replay passed all 11 cases. It exercises term exclusivity, month-end timelines, one remaining seat, trainer revocation, workout deduplication, offline over-collection, provisioning replay and isolated restore. DST cases passed in the pgTAP run. The report, receipts and member history are assessed independently from the demo fixture.
- ESLint, strict TypeScript, the isolated production build and eight unit tests passed. The artifact scan covered 248 tracked files, 392 reachable text blobs and 878 generated script, response, map or log candidates, with no credential-pattern matches. The scanner excluded binaries and text files above 4 MiB. The final index was scanned separately.

| Role | Actual Chrome evidence | Broader automated evidence |
| --- | --- | --- |
| Gym Admin | Created a walk-in and found it after reload, opened ledger and reports, used keyboard bypass, and opened the empty directory. | Invalid and repeat member actions, permission denial, trainer assignment, gym settings, pricing, renewal, attendance, billing and exports. |
| Trainer | Opened assigned member results and saw both persisted sets. Read the seeded class roster empty state. | Assignment and scope rules, template and workout actions, class roster denial, revocation and reassignment. |
| Member | Logged two sets across a reload, completed the workout, booked and cancelled a class, viewed a reversed receipt without staff memo, and saw the provider-error state. | Membership and attendance self-only views, workout privacy, duplicate and stale booking behavior, cross-gym access and malformed inputs. |
| Platform operator | An invalid MFA code failed. The synthetic challenge passed. Prepared a staged gym, used the recipient flow, and verified suspension removed the first Admin workspace and restoration returned it. | Permission scope, invitation replay, managed SQL audit operations and operator revocation. Real managed Auth, SMTP, and transport interruption testing remain pending. |

## Performance scope

Browser measurements use a warmed local production server with synthetic API responses, a desktop and three responsive viewport sizes. They cannot represent public network or field experience. See the [visual evidence](ui-audit.md) for exact laboratory observations. The goal is field p75 LCP at most 2.5 seconds, INP at most 200 milliseconds and CLS at most 0.1. [Web Vitals](https://web.dev/articles/vitals)

Membership history and attendance use scoped indexes and bounded requests. Classes index gym time and trainer time. Billing indexes receipt, obligation and recorded date. `src/lib/reports/read.ts` uses one database aggregation RPC after authorization. Role pages still require verified Auth and membership calls before dependent reads.

In restored native PostgreSQL 17.12, the test ran `EXPLAIN (ANALYZE, BUFFERS)` under the synthetic Gym Admin role. The one-row attendance page reported 10.897 ms planning and 10.396 ms execution, with a sort beneath the limit. The restored report took 217 ms end to end including process startup. These small fixtures cannot establish index choice, cache behavior, or concurrency load for large tenants. Run the same probes with representative staging cardinalities before setting a latency budget.

## Remaining acceptance gates

- Separate the isolated demonstration and a real release. Managed Auth, Realtime/Storage configuration, final Data API exposure, SMTP, production proxy settings, operator recovery and client policy approvals remain open.
- The recovery SQL is ready for a new reviewed deployment plan. The hosted release must review and rehearse the exact nine-file pending manifest before authorized application.
- Browser checks were representative. Exhaustive combinations of negative, interruption, retry and persistence cases require a broader test project. The single integrated local run and native database fixtures cover additional cases without treating them as direct browser evidence.

## Changed files

- Application and launcher — `src/components/portal/portal-shell.tsx`, `scripts/senior-demo.mjs`.
- Database — `supabase/migrations/20261202000900_restrict_recovery_tenant_access.sql`, `supabase/tests/database/principal_isolation.test.sql`, `supabase/tests/database/production_hardening.test.sql`.
- Verification — `tests/auth.integration.test.mjs`, `tests/membership-plans.concurrency.test.mjs`.
- Documentation — `docs/quality-audit.md`, `docs/feature-inventory.md`, `docs/security-matrix.md`, `docs/ui-audit.md`, `docs/senior-demo-guide.md`, `docs/quality-backlog.md`, `docs/release-runbook.md`.
- Browser evidence in `docs/assets/quality-audit/` — `admin-desktop.jpg`, `admin-mobile.jpg`, `member-desktop.jpg`, `member-mobile.jpg`, `platform-desktop.jpg`, `platform-mobile.jpg`, `reports-desktop.jpg`, `skip-link-after.jpg`, `skip-link-before.png`, `trainer-desktop.jpg`, `trainer-mobile.jpg`, `workout-completed-mobile.jpg`.
