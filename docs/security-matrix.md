# Authorization verification matrix

Each grant below assumes an active tenant, active role, and normal permanent user session. Recovery, anonymous Auth, revoked roles, and suspended gyms are denied tenant access. The positive fixtures in `supabase/tests/database/principal_isolation.test.sql` use two gyms with distinct Admins, Trainers, Members, plans, assigned workouts, bookings and receipts. Application integration uses loopback synthetic Auth and the real Next.js routes.

| Resource | Platform operator | Gym Admin | Trainer | Member | Application and database evidence |
| --- | --- | --- | --- | --- | --- |
| Platform directory, provisioning, suspension and audit | Current grant, matching capability, fresh TOTP | Denied without an independent platform grant | Denied | Denied | `src/lib/platform/access.ts:20`, `supabase/migrations/20261202000800_require_fresh_operator_mfa.sql:28`, `platform_provisioning.test.sql` |
| Invitations | Provision capability issues and cancels | Invitation recipient may accept for own confirmed identity | Recipient flow independent of existing gym role | Recipient flow independent of existing gym role | `src/app/(portal)/platform/actions.ts:67,86`, `supabase/migrations/20261202000700_operation_budgets.sql:254`; identity, replay and serialized activation regressions |
| Settings and plan catalogue | No implicit tenant access | Own gym, supported edits only | No writes | No writes | `src/lib/auth/gym-access.ts:77`, `gym_settings.test.sql`, `membership_plans.test.sql` |
| Members and terms | No implicit access | Own gym reads, add walk-in, edit name, append terms | Training details for assigned active members only | Own linked record and term history | `src/lib/members/directory.ts:17`, `supabase/migrations/20261129000500_member_dashboard_reads.sql:22`; profile and membership tests |
| Attendance | No implicit access | Own gym read and check-in | Denied | Own linked visits | `src/app/(portal)/gyms/[gymId]/admin/attendance/actions.ts:14`; `attendance.test.sql` and concurrent check-in |
| Primary trainer assignment | No implicit access | Own gym assign, reassign, end | Own current assignments read | No admin operations | `src/app/(portal)/gyms/[gymId]/admin/trainers/actions.ts:13`; `trainer_assignments.test.sql` and lifecycle contention |
| Workout and prescription | No implicit access | Own gym oversight and library additions | Own templates and currently assigned members | Own workouts, sets and completion | `supabase/migrations/20261201000300_workouts.sql:109`; `workouts.test.sql` and the independent two-gym matrix |
| Classes | No implicit access | Own gym schedule and roster | Own taught rosters | Availability, own booking and cancellation | `src/app/(portal)/gyms/[gymId]/[portal]/classes/actions.ts:45`; `class_scheduling.test.sql`, `production_hardening.test.sql` and the last-seat contention test |
| Ledger, receipts and reversals | No private tenant financial access | Own gym methods, obligations, payments and full reversal | Denied | Own published balance and receipts, staff notes excluded | `supabase/migrations/20261202000700_operation_budgets.sql:69`; `manual_billing.test.sql`, `principal_isolation.test.sql` and payment concurrency |
| Reports and CSV | No implicit access | Own gym only | Denied | Denied | `src/app/(portal)/gyms/[gymId]/admin/reports/export/route.ts:8`; `gym_reporting.test.sql` and route authorization tests |

## Lifecycle and direct boundaries

- Gym identity and role come from verified membership records. Changing profile or JWT user metadata does not change permission. Direct Supabase writes still require grants and RLS. Finance and platform operations use bounded RPC wrappers with private restricted owners and fixed search paths.
- Trainer revocation, reassignment and member archival remove workout and roster access according to the resource policy. Restoring a trainer role requires a new primary assignment. Future class bookings release on member loss of eligibility and keep their history.
- Platform revocation blocks new authorized operations. Recovery requires a signed TOTP event after the grant cutoff. Tenant recovery sessions are now rejected independently at the database identity helper. See `supabase/migrations/20261202000900_restrict_recovery_tenant_access.sql:4`.
- This matrix describes tested representative operations and source-reviewed boundaries. Exhaustive live PostgREST, provider claims, managed Auth, proxy rules and every URL/form permutation remain pending.
