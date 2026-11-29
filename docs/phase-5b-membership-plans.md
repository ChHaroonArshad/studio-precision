# Phase 5B Membership Plan Catalogue

Gym Admins open Membership Plans from the existing gym workspace at `/gyms/[gymId]/admin/membership-plans`. The catalogue lists existing plans and supports creation, deactivation, and reactivation. Creating the first plan locks the gym’s configured currency.

## Tenant and pricing model

- `membership_plans` gives each plan a UUID and a required gym foreign key. A partial unique index enforces one active plan per trimmed, lowercase name within a gym. An inactive plan can share the name with a replacement. To reactivate it, first deactivate the active plan using that name.
- Plans store duration in whole months. The form offers monthly, quarterly, and yearly presets and a custom duration of 1 to 60 months.
- A price is stored as a positive `bigint` count of minor units, capped at 999,999,999,999 minor units. Free and complimentary plans are deferred. The form parses decimal text with integer arithmetic and rejects excess decimal places, exponent notation, and grouping separators. For example, JPY allows whole units, PKR allows two decimal places, and KWD allows three. The stored currency code and minor-unit precision preserve the exact terms. [SIX ISO 4217 list](https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml)
- Server Actions verify Gym Admin membership and recheck the configured currency. The database independently requires the inserted currency to match the active gym’s settings and applies RLS on all catalogue operations. Authenticated callers have explicit column grants. Only `status` can be updated. Authenticated callers cannot delete plans, and the migration adds no service-role grant.
- A plan’s name, description, duration, price, currency, and ownership are fixed after creation. To change terms while keeping the same name, deactivate the old plan and create an active replacement. Deactivation controls future availability and preserves the row.
- A foreign key from the plan’s `(gym_id, currency)` to the settings row prevents currency changes as long as any plan exists, including inactive plans. PostgreSQL locks the referenced key during plan creation. If creation commits first, the currency change fails and rolls back the whole settings save. If the currency change commits first, a concurrent insert using the old currency fails. The existing settings RPC can still save settings that retain the locked currency.

## Future assignments and payments

A future assignment should select an active plan within the member’s gym and copy its plan ID, price, currency, scale, and duration into historical assignment terms. Enforce the same-gym relationship with a composite foreign key when introducing assignments. Payment records should copy the agreed amount and currency from the assignment. Renewals can explicitly select the current plan or carry forward historical terms according to the approved policy.

Phase 5B stores the catalogue price without tax calculation or tax-inclusive/exclusive assumptions. Billing and assignments are outside this migration.

## Deferred decisions

Future currency changes require a separately approved process that preserves historical prices. Before assignments or billing, confirm how renewals choose terms and whether prices include tax.

## Local verification and activation

Review and deploy `20261129000200_membership_plans.sql` followed by `20261129000300_lock_gym_currency_after_plans.sql` in the same deployment window. The first migration creates the catalogue with API access denied. The second installs the currency lock and grants the approved columns in the same migration, so a partial deployment leaves the catalogue closed. Verify that both migrations are recorded and the foreign key is validated before opening the catalogue. The second migration leaves the deployed Phase 5A migration file and the settings RPC and its permissions intact. Its executor needs ownership of `gym_settings` and the new table, plus the permissions to create the new objects. The migrations add no public RPC or new exposed schema.

The route displays an activation-pending state until the catalogue table and its grants are available. The application and database tests use disposable fixtures. To exercise the lock in both transaction orders, point `STUDIO_TEST_POSTGRES_BIN` at a local PostgreSQL 17+ bin directory and run `node --test tests/membership-plans.concurrency.test.mjs`. The test starts its own temporary loopback-only database.
