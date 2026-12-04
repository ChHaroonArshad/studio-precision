# Phase 23 product quality audit

This audit covers the public entry and recovery flows, Gym Admin operations, Trainer assignments and coaching tools, Member self-service, and the MFA-gated platform workspace. Browser and integration exercises use two synthetic gyms and isolated identities. PostgreSQL security tests and concurrency tests exercise the migrations separately.

## Confirmed findings

One Medium and seven Low findings were confirmed, including a local demo fixture issue. The checks found no confirmed Critical or High issues within the exercised scope.

| Severity | Finding and impact | Correction and regression coverage |
| --- | --- | --- |
| Medium | After signing out in a second Chrome tab, the first tab still showed private Member records when refocused. This was reproduced against the original checkpoint. | `src/components/pwa/browser-lifecycle.tsx:31` conceals the private page and reloads through the server on a browser session change. `src/lib/supabase/server.ts:10` issues an opaque marker on sign-out and account transitions. `tests/auth.integration.test.mjs` checks marker rotation. The two-tab Chrome check exercises actual sign-out and refocus. |
| Low | Marking already-read notifications could return success without changing a row. The RPC returns `false` when the operation updates nothing. | `src/app/(portal)/gyms/[gymId]/[portal]/notifications/actions.ts:44` refreshes the inbox and reports the no-op. The integration fixture returns the database-equivalent result and tests a repeated submission at `tests/auth.integration.test.mjs:2060`. `supabase/tests/database/communications.test.sql` confirms that the database reports the no-op. |
| Low | Marking the last unread notification removed the action form along with its success announcement. | `src/components/communications/form.tsx:8` and `src/components/communications/workspace.tsx:51` keep the feedback mounted and remove the unavailable submit control. The Chrome test submits the live form and checks both the success message and the persisted caught-up state. |
| Low | Live Member navigation could scroll to a destination while leaving keyboard focus in the drawer. Nutrition, progress, and notifications were grouped under Billing. | `src/components/role-dashboard/role-dashboard.tsx:182` and `src/components/role-dashboard/navigation.tsx:43` introduce a Member tools destination. Live and fallback targets are focusable. The browser test checks focus after selecting Workouts, Sessions, Billing, and Member tools. |
| Low | The Trainer search prompt clipped in a narrow viewport. | `src/components/trainers/trainer-pages.tsx:193` shortens the hint and gives the search field its own row on the narrowest screens. The visual review compares the rendered controls. |
| Low | A Trainer detail link's name differed from the visible label. Speech control users may have been unable to activate the link by its displayed text. | `src/components/trainers/trainer-pages.tsx:87` starts the accessible name with “View details” and keeps member context. The integration and accessibility checks assert the corrected name. |
| Low | Small gold status badges on Member workouts and platform pages measured 4.44:1 contrast against the soft gold surface. | `src/app/globals.css:26` darkens the shared gold text token to bring contrast to 5.31:1. Chrome accessibility checks cover both affected views. |
| Low | The local demo's seeded Gym Settings response omitted the joined gym name. The page displayed its data error state until the synthetic gym was renamed. | The fixture at `tests/auth.integration.test.mjs:952` supplies the authorized gym's seeded name until the first rename. This returns the same joined data shape as the database. The targeted Chrome test opens and saves the populated synthetic form. |

The session marker contains a random value. Cookies and the server-side authorization checks remain authoritative. This browser measure addresses stale content in the same cookie context. It cannot recall content already read or downloaded on another device.

## Coverage and limits

- Reviewed entry, login, recovery, workspace selection, protected role entry, and platform MFA, provisioning, invitations, suspension, and audit history. Role changes, anonymous identities, revoked memberships, and cross-gym scope are covered by the integration and database suites.
- Reviewed Gym Admin membership, attendance, trainers, workouts, scheduling and waitlists, billing and reporting, communication, nutrition, CRM, retention insights, and branding. Trainer and Member data stays scoped to the existing assignment and identity boundaries.
- The PostgreSQL suites exercise row and column restrictions, definer boundaries, immutable history, scoped reads, and denials. Concurrency checks cover competing membership, training, attendance, booking, payment, and provisioning operations. Protocol and unit tests exercise payment integrity, input validation, privacy, and the service worker's network-only behavior.
- Reviewed server actions, RPC result handling, mock and simulator entry points, tenant-scoped indexes, pagination, and private response caching. The retention query aggregates scoped activity over a bounded window. Measure representative query plans and latency on staging with populated tenants before launch.
- Chrome reported 651,207 to 845,779 decoded script bytes on initial navigation across the surveyed views. These are local decoded resource measurements. Capture transfer sizes and load times on representative staging devices and networks before setting budgets.

## Automated results

| Check | Result |
| --- | --- |
| ESLint and strict TypeScript | Passed |
| Production build | Compiled and served from an isolated loopback workspace with local font assets and synthetic Auth and Data API responses |
| Full Next.js integration | One uninterrupted run passed all 58 scenarios. A later run after the browser fixes passed 54 scenarios before the loopback server stopped responding. The four interrupted scenarios and the affected workflows were rerun separately on the final source. |
| PostgreSQL 17.5 and pgTAP | 1,597 assertions across 27 suites passed |
| Native PostgreSQL 17.12 concurrency and date checks | 21 passed |
| Unit and protocol | 30 passed |
| npm audit | Zero reported advisories |
| Credential scan | Zero candidates across tracked source, 620 reachable text blobs, and 47 production client artifacts |
| Browser survey | 50 rendered views across four sizes, 10 WCAG-tagged axe scans, plus role guards, keyboard navigation, reduced motion, notification persistence, and cross-tab sign-out |

See [visual evidence](phase-23-ui-review.md) and [remaining release gates](phase-23-remaining-gaps.md).

## Follow-up stabilization

The follow-up started from `ff4b2303a06c374a639ec9155420b0b2745d5977` on `feature/tenant-foundation`. It kept all 31 migrations, database grants and RLS policies unchanged. All exercises used loopback fixtures or disposable local PostgreSQL.

| Severity | Evidence and fix |
| --- | --- |
| Medium | An idle PostgreSQL error was unhandled in the optional private media verifier. A synthetic `pg` pool disconnect failed on the checkpoint and passes with the listener at `src/lib/exercise-media/storage.ts:52`. `pg` discards the idle connection and the app avoids logging provider details. This checks verifier resilience. It does not exercise native Storage. |
| Medium | The synthetic demo inherited the private media verifier configuration from the caller. `tests/auth.integration.test.mjs:1358` now strips hosted integration settings for both fixture launchers. `scripts/senior-demo.mjs:139` explicitly disables media verification and payment simulation. The regression uses placeholder settings only. |
| Low | The senior demo reconciliation panel returned canned totals unrelated to its ledger. Its report branch now sums exact minor units by recording date at `tests/auth.integration.test.mjs:1339`. The seeded USD ledger showed 30.00 gross, 12.00 reversed, 18.00 net, and 31.00 outstanding in Chrome. The unit test includes a prior-period balance and a reversal in a subsequent period. |
| Low | The protected Member header clipped its workspace label on mobile. The title wraps at `src/components/role-dashboard/dashboard-shell.tsx:31`. The browser checked the full label at mobile and checked reflow at all four sizes. |

The integration checkout disables Turbopack source maps and keeps recent launcher output when the child exits. Release builds use the normal project configuration. `npm run test:auth` passed all 58 scenarios in one uninterrupted invocation in 7m 51s, with the original timeout. ESLint, strict TypeScript, the senior demo production build, and 33 unit and protocol tests passed. The dependency audit reported zero advisories. The credential scan reported zero candidates across tracked source, 641 reachable text blobs and 47 production client artifacts.

The local database replay covered 27 pgTAP suites and 1,597 assertions on PostgreSQL 17.5. The 21 native PostgreSQL 17.12 checks covered concurrency and date handling. The attendance plan probe measured approximately 7 ms planning and 12 ms execution on synthetic data. Obtain representative plans before setting production performance targets.

An additional optional PostgreSQL-backed browser rehearsal for the waitlist seat offer and simulated online payment/refund flow did not pass its initial synthetic sign-in. The failure occurred before those UI actions and before any fixture record was changed. The lower-level waitlist/payment protocol tests and PostgreSQL suites passed, but that specific end-to-end rehearsal remains unverified. Do not treat the failure as evidence that the production authentication flow is broken: the test used an isolated fake Auth adapter and its account did not establish a browser session.

Chrome exercised the exact senior demo's production build across 49 views at four sizes. Ten WCAG-tagged axe scans passed. The walkthrough used Gym Admin, Trainer, Member and platform operator sessions to check persistence and authorization. The PWA returned its generic offline page when an isolated proxy cut loopback transport, left CacheStorage empty, and restored authenticated access on reconnect. Native installation remains unverified.

## Final browser rehearsal sign-off (2026-12-04)

Starting checkpoint: `3d89f825d2b2b985b35692f3e70f45fe581de763`. Application source and migrations were not changed.

The prior sign-in failure was test setup. The Chrome script cleared cookies while the page was private. `BrowserLifecycle` observed its session marker disappear and reloaded the protected route, which correctly redirected to `/login?status=session-required`; the harness incorrectly required `/login` without a query. Switching synthetic identities through the app's Sign out action fixed the test setup without bypassing the guard.

On a fresh disposable PostgreSQL 17.12 database, Chrome joined a full class waitlist, observed position 1, and verified that cancellation promoted the waiter. A read-only database query then confirmed the accepted waitlist record, its active booking, and the original booking's cancellation timestamp. A new page load showed the accepted member booking. These synthetic records were in the temporary local cluster, which was stopped and removed.

The online simulator page created an initiated synthetic checkout and showed that no ledger entry had been posted. Its callback returned a timeout while Next failed to compile the callback route with `os error 112` (disk full). Settlement, receipt, refund, and duplicate callback browser checks remain unverified. The simulator never contacted a payment provider. The local drive reached zero free space during this rehearsal.

The current source checks run after this rehearsal were ESLint and strict TypeScript, both passed. The 33 unit/protocol tests and 21 native PostgreSQL checks passed at the starting checkpoint. A fresh combined unit/native run passed 19 PostgreSQL concurrency subcases, but the separate archive-restore subcase failed and the runner reached its 180-second limit; the run was interrupted after the timeout. It did not produce a passing aggregate result. **Archive restore is UNVERIFIED.** The established 59-test integration run and 1,597 pgTAP assertions remain the last complete passing runs because application source has not changed.

One test-created PostgreSQL directory remains at `%TEMP%\studio-plans-race-i7Cq9z`; no PostgreSQL process is running, but Windows denied cleanup even with elevated execution. The rehearsal's own browser/PostgreSQL lab directory and listeners are gone. Earlier project runs were not removed.

**Local engineering verification: CONDITIONAL.** The committed checkpoint's full suite remains green, but the final payment browser flow and new restore rerun did not complete in this low-disk environment.

**Supervised synthetic senior demo: GO, scoped.** Use only the previously verified walkthrough. Keep payment simulation and native media verification disabled. Do not present the unfinished payment simulator browser flow as demonstrated.

**Production launch: NO-GO.** Native PWA installation, native Supabase Storage, managed recovery, provider sandbox, and client acceptance remain open release gates.
