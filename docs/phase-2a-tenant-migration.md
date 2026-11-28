# Phase 2A tenant migration plan

Draft for approval. The target is the existing `studio-precision-dev` project. This document describes the first migration. SQL, hosted configuration changes, and test-user provisioning require separate approval.

## Schema and relationships

Use UUID identifiers, explicit foreign keys, and timestamp columns with time zone. Collect only the data needed for the first workflows.

| Table | Proposed shape and constraints |
| --- | --- |
| `gyms` | Tenant root with an ID, name, unique slug, status, and creation timestamp. A suspended gym blocks operational access. |
| `profiles` | Global profile keyed by `auth.users.id`, with name and optional contact details. Store tenant access and roles in `gym_members`. |
| `gym_members` | Maps a login to a gym, with one role and status per pair. Foreign keys reference `gyms` and `auth.users`. Enforce unique `(gym_id, user_id)` and index `user_id` for the caller's membership lookup. Initial gym roles are Gym Admin, Trainer, and Member. |
| `members` | Gym-owned customer record, with a required `gym_id`, a gym-scoped member number, name, status, and approved optional contact fields. Keep `user_id` nullable for walk-ins. Use a composite FK from `(gym_id, user_id)` to `gym_members` so a populated user link requires membership in that gym. Enforce unique `(gym_id, member_number)`. |

Keep tenant and identity links immutable in ordinary edits. Archive customer records through an authorized operation when approved. Review account deletion, historical retention, and any one-login-per-customer constraint before finalizing foreign-key actions.

## Grants and row-level security

Enable RLS on all four tables and define grants and policies in the same migration transaction. Revoke inherited or default broad table grants for API callers where applicable. Give `anon` zero access to these tables. Scope user policies to `authenticated` and require a verified user identity in application authorization once sessions are wired.

| Table | Reads | Writes |
| --- | --- | --- |
| `gyms` | Active users of that gym can read its basic metadata. | Reserve creation, suspension, and other edits for reviewed operations. |
| `profiles` | Read the caller's own profile. | Allow edits to approved profile columns only. Provisioning and identity changes require trusted operations. |
| `gym_members` | Read one's own active membership or the roster as an active Gym Admin in that gym. | Deny direct role, status, identity, and tenant writes. Future changes require narrowly scoped, audited operations. |
| `members` | Active Gym Admins see their gym's records. A customer with an active Member role sees their own linked record in that gym. Trainer access waits for assignment-scoped policies. | Allow Gym Admin inserts and ordinary field updates for their active gym. Restrict inserts to approved columns with a checked `gym_id` and database-owned defaults. Exclude `gym_id`, user links, and sensitive status changes from general update grants. Hard delete stays denied. |

Use operation-specific policies with `USING` for existing rows and `WITH CHECK` for proposed inserts and updates. A UI-selected gym or guessed row ID is only a lookup input. Use the row's gym, current membership and role, and gym status for authorization. Keep `gym_id` out of the update grant even for a user with access to both gyms.

### Non-recursive policy helpers

Keep the `gym_members` self-read identity check direct. Use a narrowly scoped `SECURITY DEFINER` helper for active-tenant and role checks that must read `gym_members` and `gyms`, including admin roster access. The helper should take a gym ID, derive the caller from `auth.uid()`, return a boolean, and return false if identity or active membership is absent.

Put the helper in a schema excluded from the Data API. Fix the search path, qualify database objects, and use static SQL. Give a dedicated `NOLOGIN` owner only required column reads and its own non-recursive RLS read policies. Keep that owner outside the application roles and without `BYPASSRLS`. Revoke default function execution from `PUBLIC` in the creation transaction and grant execution to the user role that needs it for policy evaluation.

Platform Super Admin is separate from gym roles. Defer platform privilege provisioning in this migration. A later trusted platform role may access tenant metadata, aggregates, and audited tenant status actions. Private support access is denied by default. Any future exception needs explicit approval, tenant scope, expiry, and an audit trail.

## Review and verification order

1. Approve the field lists, statuses, membership lifecycle, owner onboarding policy, and privileged write boundaries.
2. Confirm the hosted project reference, current schema and grants, exposed schemas, hosted signup settings, and the rollback plan. Prepare executable SQL after review.
3. After explicit authorization to change the development database, review the target and pending migration, apply the initial schema and policies together, and verify constraints and grants.
4. Use synthetic Gym A and Gym B fixtures. Run application-level checks with a publishable key and ordinary signed-in users. Use privileged access only for approved fixture setup and independent state verification.

| Fixture or operation | Expected result |
| --- | --- |
| Gym A and B admin list, insert, or edit members | Own-gym operations succeed. Other-gym reads return no rows, updates leave data unchanged, and inserts targeting the other gym are denied. |
| Admin roster and membership self-read | Return only authorized rows and complete without recursive-policy errors. Missing, revoked, and suspended-tenant memberships grant zero operational access. |
| Dual-gym account edits `gym_id`, `role`, or an identity link | Ordinary write fails even though the account can operate in both gyms. An invalid cross-tenant link also fails database validation. |
| Member, trainer, outsider, or anonymous caller | Member reads only their own linked record. Trainer and outsider receive zero unassigned member records. Anonymous access and attempts to self-promote are denied. |
| Platform support identity without an approved grant | Private customer data stays inaccessible, including via the Data API. |

Treat the isolation and write-integrity checks as the gate before connecting tenant data to the UI.
