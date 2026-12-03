# Phase 23 · Product quality and security audit preparation

Use the Phase 22 checkpoint as the review base. Reuse the existing authorization matrices, security findings and launch runbook. Review what changed since those baselines, with the release still NO-GO. [Earlier security audit](security-audit.md) · [Authorization matrix](security-matrix.md) · [Release runbook](release-runbook.md)

## Role-by-role feature inventory

| Role | Current application workflows | Boundaries and release gates |
| --- | --- | --- |
| Signed-out visitor | Login, password recovery flow, invitation instructions, and public Studio Precision manifest and offline shell | Public registration is disabled. Tenant and operator routes require verified sessions. Development previews are gated. |
| Gym Admin | Tenant workspace, gym name and operating settings, member directory and profiles, adding and renaming walk-ins, trainer assignment and history, attendance, plan catalogue and membership timeline, exercise library and workout oversight, classes and waitlists, billing obligations and manual payment reversals, reports and export, notification controls, food library and meal plan oversight, CRM and retention, branding | Ordinary Admins cannot provision privileged roles, edit protected identities, or grant platform access. Native Storage, managed messaging, and eligible payment provider activation have independent gates. |
| Trainer | Assigned-member search and profiles, exercise creation, workout templates and assignment, completion review, class rosters, notification inbox, assigned-member nutrition plans and progress views, authorized gym branding | Access follows the current assignment. No tenant billing, Gym Admin configuration, unrelated customer records, or private platform operations. |
| Member | Own membership terms and history, attendance, workouts and performed sets, class bookings and waitlists, authorized billing balances and receipts, notifications, nutrition diary and assigned plans, progress and export, authorized gym branding | No unlinked customer data, other members’ data, direct attendance writes, plan assignments, or role management. The online payment simulator is local only. |
| Platform operator | TOTP step-up and capability-gated tenant provisioning, first Admin invitations, activation, suspension and restoration, platform audit | Operator bootstrap and recovery remain authorized custodian tasks. No general tenant data access, customer impersonation, or ordinary self-service privilege assignment. Managed invitation delivery remains a release gate. |

## Prioritized delta audit

| Priority | Area | Evidence required |
| --- | --- | --- |
| P1 | Nutrition and progress privacy | Use two populated gyms to check diary, measurement history and export after reassignment, revocation, recovery, suspension and account switching. Confirm client consent, retention and correction rules. |
| P1 | Native exercise media | Rehearse content verification, quota, private object ownership, arbitrary-path denial, authenticated playback and revoked access against the intended native Storage version. |
| P1 | Stripe subscriptions | Reconcile signed events under retry and delayed delivery. Verify eligible sandbox, persisted consent, merchant and tenant binding, durable ingestion and invoice consistency. Keep real charges gated. |
| P1 | Waitlist concurrency | Rehearse seats and offers under cancellation, expiry, competing claims, gym suspension and worker recovery. Verify retries preserve a single valid outcome. |
| P1 | PWA and tenant branding | Repeat cross-tenant switching, back/forward history, private no-store responses, offline disconnect and reconnect, logged-out relaunch, and install and update checks on supported Chromium and Apple devices. Confirm that only authorized staff can publish changes. |
| P1 | CRM contact privacy and consent | Verify minimal responses, duplicate handling, staff reassignment, reminder consent, no outbound sends, and agreed erasure and referral audit policy. |
| P2 | Retention quality | Check the threshold explanations, independent lead cohorts, missing data, date boundaries, accessibility, and query latency on representative two-tenant staging data. Confirm human review for all actions. |
| P2 | Cross-role product quality | Walk each role’s ordinary workflow on mobile, desktop and zoom, with keyboard and a screen reader. Review empty, interrupted, error and loading states before client acceptance. |

Record evidence per finding, reproduction environment, priority, affected roles, and owner. Track documented release gates separately from newly verified defects. [Existing quality backlog](quality-backlog.md)
