# Phase 7 trainer assignments

The Gym Admin workspace links to **Trainers**. The roster shows active and revoked trainer memberships and the count of active members currently assigned to each available trainer. Use a member profile’s **Primary trainer** panel to assign, replace, or end the link. The trainer detail page shows current links and ended history. The Trainer portal only shows the trainer’s current active customers and supports literal name or member-number search and protected detail pages.

## Database rules

- `20261201000200_trainer_assignments.sql` runs after Attendance. Composite foreign keys tie both ends of every link to the same gym. A partial unique index limits each member to one unended primary assignment. Replacement ends the existing row and starts its successor at the same timestamp. Ending keeps the row.
- The write operation requires an active Gym Admin and a current assignment ID that matches the submitted form. A transaction-level lock serializes operations for the same member. Stale submissions are rejected. The database generates timestamps and verifies that a new link connects an active member to an active Trainer in that gym.
- The public API provides invoker wrappers for the roster, scoped member details, and assignment changes. Restricted function owners in `studio_private` have narrow column grants and dedicated RLS policies. Application roles receive no direct assignment-table grants. The trainer read operation uses the authenticated identity and returns only assigned member name, number, and assignment details. Trainer access does not include member account links, profile contact information, billing, memberships, or attendance.
- On revocation, gym suspension, or member archival, the trainer loses access on subsequent reads. Unended links remain visible to the Gym Admin, who can end them or reassign an eligible member. Reinstating access can restore an unended link. Assignment timestamps are presented in UTC.

## Activation and business decisions

Review the new migration and role-creation and ownership-transfer privileges before a separately approved deployment. Keep `studio_private` outside the Data API schemas and extra search path. Before the migration is available, affected routes display an activation-pending state while existing member and membership pages stay usable. Trainer invitations, role provisioning, automatic ending on revocation or archival, secondary trainers, and training notes all require separate approval. Any future plan for reinstating trainer access should account for unended links.

Use synthetic local Auth and gym memberships for testing. `supabase/tests/database/trainer_assignments.test.sql` covers database grants, scope, tampering, and history. The native PostgreSQL concurrency suite uses `STUDIO_TEST_POSTGRES_BIN` and a disposable loopback database. The Next.js integration suite uses a local Supabase simulator.
