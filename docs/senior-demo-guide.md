# Senior engineer walkthrough

## Run it locally

1. From the reviewed branch, install the locked dependencies with `npm ci`. Use Node.js 24 for the fixture's native TypeScript loading and synthetic API.
2. Run `node scripts/senior-demo.mjs`. The production build uses an ignored temporary copy and Google font assets on its first build. The app and its synthetic provider listen only on loopback. The launcher excludes hosted connection settings and never copies environment files.
3. Open `http://127.0.0.1:3067/login`. Use the synthetic identities and passcode printed by the launcher. Use separate browser profiles or sign out when changing roles. An occupied port can be changed with `STUDIO_DEMO_PORT`.
4. Stop with Ctrl+C. The scenario starts from a fresh fixture on the next run. Demo changes stay in memory. There is no managed Supabase, SMTP, Auth signup, external payment, or operator access behind these identities.

## Guided walkthrough

| Role | Demo path | Show |
| --- | --- | --- |
| Platform operator | Sign in as `platform-operator` and open `/platform`. Use the fixture MFA code. | Active Aster and Birch studios, suspended Closed Studio, preparation and first-Admin invitation. For an interactive invitation use the reserved invitee identity and fixture-only code printed by the launcher. Check the audited staged-to-active transition. |
| Gym Admin | Sign in as `gym-admin` to Aster Studio. | Search the Members Directory, open Dara's profile, create a synthetic walk-in, review Gym Settings and Membership Plans, and check the trainer and workout views. In Billing, Alex has a partial balance and a reversed receipt. Show Reports and CSV. |
| Trainer | Sign in as `workout-trainer` for Dara's assigned workouts or `class-trainer` for the seeded class roster. | The completed workout has stored sets, the current assignment is open, and the seeded class distinguishes staff roster information from Member availability. |
| Member | Sign in as `workout-member` for membership, attendance and workouts, `class-member` for booking, or `billing-member` for receipts. | Active and previous memberships, today’s attendance, a completed workout, a current workout to log, a future assignment, one available and one full class, and own billing and receipt history. |

Use `other-admin` to see the Birch workspace, `suspended-admin` to see the unavailable workspace, `directory-empty` for an empty directory, and `dashboard-error` to see a recoverable provider-data error. The synthetic provider contains separate people for module scenarios. It is designed for demonstrations and UI assertions. Use native PostgreSQL for cross-tenant, capacity, accounting and revocation proof.

## Architecture

```mermaid
flowchart LR
  B[Browser] --> N[Next.js App Router and Server Actions]
  N --> A[Supabase Auth claims and HTTP-only session]
  N --> D[Server data access and current role checks]
  D --> P[PostgREST with the user's session]
  P --> R[PostgreSQL RLS on tenant relations]
  P --> F[Explicit RPC allowlist]
  F --> W[Private restricted roles and transactional operations]
  W --> R
  O[Authorized database and Auth custodians] --> M[Audited operator maintenance and factor enrollment]
  M --> W
```

In a deployed app, Auth signs the session. Server requests verify identity and current authorization. PostgreSQL independently enforces scope using tenant identity and grants. Sensitive writes move through narrow operations with transaction constraints. The demo replaces the provider endpoints with the synthetic fixture. The [security matrix](security-matrix.md) and [staging procedure](release-staging-and-recovery.md) show how to verify the real database separately.
