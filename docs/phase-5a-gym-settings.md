# Phase 5A Gym Settings

Gym Admins open Settings from the existing portal at `/gyms/[gymId]/admin/settings`. The page uses the signed-in user’s Supabase session. Before the migration is applied, it shows an activation-pending state.

## Storage and access

- `public.gyms.name` remains the workspace display name, so the account page and gym portals continue to agree.
- `public.gym_settings` holds one row per gym for timezone, currency, opening hours, and the last edit timestamp. Keeping these fields separate preserves the existing gym projection for Trainers and Members and keeps administrative preferences behind their own RLS policies. The first save creates the row. Existing gyms need no data backfill or automatic defaults.
- Active Gym Admins of active gyms may rename their gym. The Server Action verifies that access on every save and sends one write request to `public.save_gym_settings`. The exposed function is a security-invoker wrapper. The implementation runs in `studio_private` as a dedicated non-login role that cannot bypass RLS or own either table. The implementation rechecks the request identity using the existing membership helper. [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Both writes run in the same PostgreSQL transaction. The form reads the gym name and edit timestamp from one database snapshot and keeps that timestamp with its draft through validation errors. A successful edit strictly advances the timestamp. A stale token or duplicate first save returns false before attempting the rename, and the form requires a reload. A rejected rename rolls back the settings row and edit token, including on first setup. [PostgREST request transactions](https://docs.postgrest.org/en/stable/references/transactions.html)
- The database allows authenticated Gym Admins to read their own settings. Ordinary API roles have no direct write grants on either table. The writer role receives only the column privileges needed to insert or update settings and update the gym name. Gym ID, slug, status, and role assignments stay outside the editable fields. `anon` and `service_role` have no new privileges.

## Timezone, currency, and hours

A Gym Admin must choose a named IANA timezone and an ISO 4217 currency at first setup. Both fields start blank. The currency allowlist follows the SIX current list dated 2026-09-17 and excludes fund codes and entries without a defined minor unit. The application and SQL constraint use the same list. [SIX ISO 4217 list](https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml)

Weekly hours are stored Monday through Sunday as local wall-clock times. Each day is closed or has one interval, with closing later on the same day. The saved values remain in local time when clocks change. A first-time form starts with all days marked closed, while the gym remains unconfigured until a successful save. Split shifts, overnight intervals, full 24-hour operation, holiday exceptions, and scheduling rules for daylight-saving transitions are deferred.

## Currency after billing is introduced

Before financial records can be written, extend the database save operation to prevent ordinary currency changes after the first financial record for a gym. Apply that rule in the same transaction and coordinate with concurrent financial writes. Historical amounts must keep their original currency. Phase 5A has no financial records and permits currency edits.

## Activation review

Review `20261129000100_gym_settings.sql` after the existing five tenant migrations. Before application, confirm that the actual migration executor owns or can manage the affected objects, can create and transfer ownership to the settings writer, and can temporarily inherit the existing policy-reader role to grant its helper to the writer. The migration removes both temporary memberships. Keep `studio_private` outside the exposed schemas and extra search path.

In the approved deployment workflow, dry-run the single expected migration. After application, verify the Data API exposes the permitted `public.gym_settings` read and `public.save_gym_settings` RPC, especially where automatic exposure is off. Verify that neither helper exposure nor direct table writes are available to ordinary API roles.

After an approved activation, use an ordinary Gym Admin session to verify first save and reload, then verify cross-gym and wrong-role denials. The pgTAP suite exercises grants, RLS, constraints, stale edits, and transaction rollback against disposable databases. The application integration suite uses a local simulated Supabase service.
