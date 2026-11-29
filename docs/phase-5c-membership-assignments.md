# Phase 5C Membership Assignments and Renewals

Gym Admins assign or renew a membership from the member’s profile. The profile shows the current term, any latest scheduled term, expiry, and complete paginated history. The form previews the expiry before saving.

## Calendar and renewal rules

- Terms use calendar dates in the gym’s configured IANA timezone. The start date is included and the expiry date is excluded. A renewal can start exactly on the previous expiry date. The gym’s current timezone determines which date counts as today. Changing the timezone leaves recorded dates intact.
- PostgreSQL adds the snapshotted number of calendar months to the selected start. A day beyond the target month’s length clamps to its last day. January 31, 2024 plus one month expires February 29. A consecutive one-month renewal starts February 29 and expires March 29. February 29, 2024 plus twelve months expires February 28, 2025.
- The first form defaults to today. Renewal defaults to the later of today and the last term’s expiry. A Gym Admin can choose another date, including a deliberate gap or backdating, as long as it starts at or after the last term’s expiry. The form warns when a start is before today in the gym’s timezone or when it leaves a gap after the last expiry. Renewals append a new term using an active plan selected at renewal time.
- Assignment records show the plan price agreed for the term. An assignment does not record a payment. Payments, refunds, cancellation, proration, and automated billing are deferred.

## Database and authorization

`20261129000400_membership_assignments.sql` adds `membership_assignments`. Each term is scoped to a gym and member. Composite foreign keys protect the member, plan, and previous term references. Plan name, exact minor-unit price, currency, precision, and duration are copied by PostgreSQL. An inactive plan remains referenced by its historical terms.

A GiST exclusion constraint rejects overlapping date ranges. A unique predecessor constraint treats a missing predecessor as a single initial slot. Two concurrent tabs can neither create two initial terms nor append two renewals to the same predecessor, even if they choose different dates. An out-of-date form must be reopened after reviewing the timeline.

Authenticated callers have column-level read grants subject to Gym Admin RLS. A public invoker RPC calls a restricted, non-login function owner in `studio_private`. It checks active Gym Admin access and uses one insert statement to read eligible active member and plan rows in the target gym and copy the plan terms. The function owner has no source-table writes, RLS bypass, update, or delete grant. Trainer, Member, anonymous, and service roles gain no assignment access.

## Deployment review

The profile keeps its existing member details available while assignment permissions are pending. Before deployment, verify the expected history through `20261129000300`, the migration executor’s ownership and role administration permissions, and support for the trusted `btree_gist` PostgreSQL extension. Keep `studio_private` outside both Data API schema lists. The expected migration queue contains only `20261129000400_membership_assignments.sql`.

Run the date tests with `node --test tests/membership-dates.test.mjs`. The existing native PostgreSQL concurrency runner covers both Phase 5B currency races and Phase 5C timeline races. It requires `STUDIO_TEST_POSTGRES_BIN` and uses a disposable local database. The authentication integration tests use a localhost Supabase simulator.
