# Phase 16 · Nutrition and meal tracking

Open `/gyms/[gymId]/admin/nutrition`, `/gyms/[gymId]/trainer/nutrition`, or `/gyms/[gymId]/member/nutrition` with an active membership in the corresponding role.

The shared library records one serving, its unit, and the source of its nutrient estimates. Gym Admins and Trainers can add foods. Gym Admins can archive or reactivate those entries. Previous food logs and plan versions retain a copy of the original serving and estimates.

A plan rotates through one to seven calendar days, starting on the assignment date. The most recent assignment applies until another starts. Assignments have one start per member per day. Authors or Gym Admins can publish immutable versions and assign any published version they are authorized to use. A future start can be scheduled up to a year ahead. Diary dates use the configured gym timezone, with UTC for gyms without a setting. A Member can backfill dates within the previous 365 days and correct an existing entry. Corrections append a revision and removal hides the corrected entry from the diary while preserving history.

The Member can see their own linked diary. Trainers can review and add general wellness guidance for currently assigned active members. Gym Admins oversee the gym's plans and library. Individual diaries require Member or currently assigned Trainer scope even for an Admin. The app does not compute clinical targets, diagnose users, or require weight or health information.

PostgreSQL keeps decimal quantities and calculates diary totals without floating-point rounding. Plan totals use the same exact decimal arithmetic in the UI. Values are rounded for display. If an included estimate has unknown fiber, the combined fiber value is unavailable. Water is recorded in milliliters and has separate totals.

The migration adds private RLS tables and two authorized RPC entry points. Direct writes and direct reads of nutrition tables are denied to ordinary API roles. Writes derive the caller from the verified Auth identity, recheck access after acquiring the shared assignment fence, match a request ID and payload fingerprint, and use revisions for stale-edit detection.

## Disposable local preview

Use the existing local PostgreSQL 17+ binaries and the loopback lab. The lab populates the catalogue with explicitly synthetic examples, including roti, chana, daal, yogurt, banana, and oats. It does not connect to Supabase Cloud.

```powershell
$env:STUDIO_TEST_POSTGRES_BIN='C:\your-local-postgresql\bin'
$env:STUDIO_PAYMENT_LAB_PORT='3079'
node scripts/payment-lab.mjs --nutrition
```

The lab prints the three workspace URLs. Sign in using the synthetic users from [the test fixture](../tests/auth.integration.test.mjs). Run the nutrition calculation tests with `node --test tests/nutrition.test.mjs`. The database tests use [the nutrition pgTAP fixture](../supabase/tests/database/nutrition.test.sql) after the migration chain, and [the native concurrency suite](../tests/membership-plans.concurrency.test.mjs) covers duplicate requests and competing corrections.

## Decisions for a hosted release

- Approve diary disclosure to the currently assigned Trainer and decide if Member consent is required.
- Confirm permitted production nutrient sources, who reviews food estimates, and how long to retain diary revisions.
- Decide whether licensed nutrition professionals need a separate role and permission model.
- Plan withdrawal, replacing future scheduled starts, and Member-managed targets can be considered separately.
