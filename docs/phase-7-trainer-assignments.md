# Phase 7 trainer assignments

The Gym Admin workspace links to **Trainers**. The roster shows active and revoked trainer memberships and the count of active members currently assigned to each available trainer. Use a member profile’s **Primary trainer** panel to assign, replace, or end the link. The trainer detail page shows current links and ended history. The Trainer portal only shows the trainer’s current active customers and supports literal name or member-number search and protected detail pages.

## Database rules

- `20261201000200_trainer_assignments.sql` runs after Attendance. Composite foreign keys tie both ends of every link to the same gym. A partial unique index limits each member to one unended primary assignment. Replacement ends the existing row and starts its successor at the same timestamp. Ending keeps the row.
- The write operation requires an active Gym Admin and a current assignment ID that matches the submitted form. A private per-gym row serializes assignment writes with status transitions in that gym. A competing transaction with a stale repeatable-read or serializable snapshot must retry. The database generates timestamps and verifies that a new link connects an active member to an active Trainer in that gym.
- The public API provides invoker wrappers for the roster, scoped member details, and assignment changes. Restricted function owners in `studio_private` have narrow column grants and dedicated RLS policies. Application roles receive no direct assignment-table grants. The trainer read operation uses the authenticated identity and returns only assigned member name, number, and assignment details. Trainer access does not include member account links, profile contact information, billing, memberships, or attendance.
- Revoking an active Trainer membership, changing its role, or archiving an active member ends affected assignments in the same transaction. Restoring either record requires an explicit Gym Admin assignment before the trainer can see that member again. A gym suspension temporarily blocks trainer and admin access. Gym reactivation restores access to assignments that are still current. Assignment timestamps are presented in UTC.

## Activation and business decisions

Review the migration, including trigger creation, role creation, and ownership transfers, before a separately approved deployment. Keep `studio_private` outside the Data API schemas and extra search path. Before the migration is available, affected routes display an activation-pending state while existing member and membership pages stay usable. Trainer invitations, role provisioning, secondary trainers, training notes, and any policy that ends assignments during a gym suspension require separate approval.

Use synthetic local Auth and gym memberships for testing. `supabase/tests/database/trainer_assignments.test.sql` covers database grants, scope, tampering, and history. The native PostgreSQL concurrency suite uses `STUDIO_TEST_POSTGRES_BIN` and a disposable loopback database. The Next.js integration suite uses a local Supabase simulator.
