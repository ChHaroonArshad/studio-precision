# Phase 2B tenant foundation

The [migration](../supabase/migrations/20261127000100_tenant_foundation.sql) defines the four foundation tables, constraints, and policies. The [Phase 2A draft](phase-2a-tenant-migration.md) records the wider design and approval sequence.

## Access boundaries

- A verified Auth identity gets its per-gym role and status from `gym_members`. Tenant queries require an active membership and an active gym. Profile self-service is global and continues when a gym is suspended.
- After application grants are approved, Gym Admins can read their gym's roster and customer records, add walk-ins, and edit an active customer's name. An archived record remains visible to its gym's admins for review. Authenticated customers can read only their own linked active records. Trainers have no customer-record policy.
- Tenant provisioning, profile provisioning, role and identity changes, customer linking, archive and restore, and tenant suspension have no application write entry point in this migration. The Auth signup policy stays separate from database schema changes.
- Member numbers are unique in their own gym. A walk-in has no login link. Populated links require a membership in the same gym through a composite foreign key. The linked login is not unique per gym until the client confirms that rule.

## Future application grants

The foundation revokes table privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role`. Keep automatic exposure of new tables off. The four tables are in the exposed `public` schema, so a later, separately approved migration can publish the intended application surface by granting these column privileges to `authenticated`. RLS policies then determine which rows are available. Apply explicit column selections in the API client, especially for `gyms`. [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api)

| Table | SELECT | INSERT | UPDATE |
| --- | --- | --- | --- |
| `public.gyms` | `id`, `name`, `slug`, `status` | None | None |
| `public.profiles` | `id`, `full_name`, `phone`, `created_at`, `updated_at` | None | `full_name`, `phone` |
| `public.gym_members` | `id`, `gym_id`, `user_id`, `role`, `status`, `created_at`, `updated_at` | None | None |
| `public.members` | `id`, `gym_id`, `user_id`, `member_number`, `full_name`, `status`, `created_at`, `updated_at` | `gym_id`, `member_number`, `full_name` | `full_name` |

Keep `DELETE` and privileged lifecycle operations outside these grants. Leave `studio_private` out of both the exposed schemas and the API extra search path. Its `USAGE` and function `EXECUTE` privileges support internal RLS evaluation. The [pgTAP suite](../supabase/tests/database/tenant_foundation_rls.test.sql) rehearses the proposed table grants inside its own rollback-only transaction.

## Phase 3B portal activation

The [Phase 3C activation checklist](phase-3c-database-activation.md) covers the separate portal-read migration and the approval steps for applying it. The broader grants above remain proposals for later application features.

The signed-in account page lists eligible gyms and links to `/gyms/[gymId]/admin`, `/gyms/[gymId]/trainer`, or `/gyms/[gymId]/member`. The server checks the verified user's own membership and the gym's active status together through the Data API. Portal requests also check the requested gym UUID and exact role. The application uses the user's session and the publishable key.

Before enabling live portal access, deploy the reviewed foundation through the approved migration path. Approve the minimal `authenticated` SELECT grants for `public.gym_members(gym_id,user_id,role,status)` and `public.gyms(id,name,status)`, including the columns used to filter the two tables. Verify that PostgREST can resolve the `gym_members.gym_id` foreign key to `gyms.id` and that RLS works with ordinary authenticated sessions in the target configuration. The portal foundations require no writes and do not read `profiles` or `members`.

Provision active gyms and memberships through a separately authorized operation. Verify missing grants, suspended gyms, revoked memberships, and wrong-tenant URLs before opening access. A missing table or grant keeps the account available for sign-out while the portals deny entry. Super Admin access depends on a separate platform authorization model.

## Helper ownership and maintenance

Keep `studio_private` out of the Data API's exposed schemas. The membership helper's dedicated `NOLOGIN` owner has limited reads, explicit non-recursive policies, and no RLS bypass. The parameterless `request_user_id()` adapter stays owned by the trusted migration executor and calls only `auth.uid()`. Only the reader role gets explicit execution rights on this adapter. This lets the migration use Auth without granting access to objects in the managed `auth` schema.

The initial migration temporarily grants the trusted executor membership in the reader role and gives the reader `CREATE` on `studio_private` for the ownership transfer. It revokes both temporary grants and verifies that the reader has effective `USAGE` and lacks effective `CREATE` on `public` and `studio_private`. PostgreSQL 16+ can retain the role creator's automatic admin option, which by itself gives neither inherited access nor the ability to assume the role. The reader and application roles have no membership in one another.

To update the membership helper in a future migration, use one transaction under the authorized migration login. Grant that login temporary reader membership and grant the reader temporary `CREATE` on `studio_private`. Use `SET LOCAL ROLE studio_tenant_policy_reader`, then `CREATE OR REPLACE FUNCTION` with the same signature, `STABLE SECURITY DEFINER`, and the fixed empty search path. Keep schema-qualified references and the existing execute allowlist. Restore the executor role, revoke both temporary grants, and verify ownership and effective privileges before committing the migration transaction. Review any change to the identity adapter separately with its trusted owner because that adapter can use managed Auth privileges.

References for review are [PostgreSQL function ownership](https://www.postgresql.org/docs/17/sql-alterfunction.html), [role creator privileges](https://www.postgresql.org/docs/17/role-attributes.html), and [Supabase managed schema restrictions](https://supabase.com/changelog/34270-restricting-access-on-auth-storage-and-realtime-schemas-on-april-21-2025).

## Platform authorization later

Use a separate, trusted platform authorization source for platform admin actions. A platform role should allow only approved tenant metadata, aggregate reporting, and audited lifecycle actions. It must never auto-grant private customer access. Any future support grant should identify the requester, tenant, purpose, explicit data scope, approver, and expiry. Record grant, use, and revocation in an append-only audit trail. Privileged operations should check the actor and record the audit event in the same transaction as the change.

`service_role` can bypass RLS when it has an object privilege. The migration removes its direct access to the foundation tables and both authorization functions. Future provisioning needs separately approved, narrowly scoped database operations that validate the actor, tenant, and target and record the audit event. Broad service-role table grants would bypass the ordinary tenant policies.

## Verification before hosted use

Use the pinned Supabase CLI `3.4.0` migration runner. The foundation leaves the transaction boundary to the runner so schema changes and the migration-history row share a batch. If rehearsing the SQL directly on a disposable database, put the entire migration in one transaction. [Pinned CLI migration batching](https://github.com/supabase/cli/blob/v3.4.0/apps/cli/src/command-internal/migration-apply.ts#L426-L500)

Run the pgTAP suite against a disposable, migrated Supabase test database. With a local Supabase test stack available, `npx supabase test db` targets the local stack. The suite verifies default-deny grants before simulating the proposed application privileges. It switches to `authenticated`, sets both the individual subject claim and the JSON claims, and checks `auth.uid()` after identity changes. It covers a missing subject, an unprovisioned anonymous Auth identity, same-gym customer privacy, protected fields, and retained global profile access after revocation or suspension. It compares the original rows after rejected cross-gym updates and rolls every fixture change and grant back. [Supabase RLS testing guidance](https://supabase.com/docs/guides/database/postgres/testing-row-level-security)

To check that the suite detects policy regressions, use fresh disposable databases for two negative controls. For the first, add a test-only permissive `SELECT` policy on `members` for `authenticated` with `USING (true)`. The cross-gym visibility and trainer assertions should fail. For the second, also broaden the member update policy's `USING` and `WITH CHECK` to `true`. The cross-gym update and unchanged-row assertions should fail. Keep the weakened policies confined to disposable databases.

The initial Phase 2B review ran all 70 assertions on PostgreSQL 17.5 and 19.0 using both subject-claim conventions. The executor was a non-superuser with no grant option on managed Auth objects. The helper replacement procedure succeeded, and all fixtures rolled back. On PostgreSQL 17.5, the read-only negative control failed eight assertions, and the read-and-write negative control failed fourteen, including both original-row checks.

The corrected foundation passed all 89 assertions on PostgreSQL 17.5 and 19.0 in disposable PGlite databases, with both subject-claim conventions on each version. The suite left no fixture data or test grants. On PostgreSQL 17.5, deliberately weakened read policies failed 12 assertions. Weakened read and write policies failed 18, including both original-row checks. A transaction containing the migration and a deliberately rejected history insert rolled back all four tables, the private schema, and the reader role on both versions. The schema permission checks also aborted and rolled back the migration when `USAGE` was missing or `CREATE` was inherited. This rehearsal used a single PostgreSQL transaction to model the CLI batch. Verification of the actual hosted executor and Data API is still pending.

Before applying the migration, confirm the intended target and the effective privileges of the actual migration executor. It needs database and schema creation privileges, `CREATEROLE`, the ability to transfer the helper to the new reader role, `USAGE WITH GRANT OPTION` on `public` to issue the explicit reader grant, `REFERENCES` on `auth.users(id)`, access to call `auth.uid()`, and permission to create or use migration history. Verify that `request_user_id()` will have a durable trusted owner. The migration uses existing Auth privileges without any grant option in `auth`. Separately confirm the Data API boundary with the publishable key and signed-in test identities on an approved disposable Supabase environment.

Client decisions still open include who may provision tenants and grant roles, whether archived records may be restored or unlinked, whether one login may link to multiple customer records in a gym, and how account deletion and data retention should work. The foundation uses restrictive foreign-key deletion rules pending that decision. Confirm whether anonymous Auth identities must be categorically denied at the policy level independently of the disabled anonymous sign-in setting. The existing policies enforce profile ownership and tenant membership for `authenticated` identities.
