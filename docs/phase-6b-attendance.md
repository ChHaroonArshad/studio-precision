# Phase 6B attendance

The Gym Admin Attendance page is at `/gyms/[gymId]/admin/attendance`. The Member portal shows the signed-in member’s total check-ins and paginated visit history at `/gyms/[gymId]/member#attendance`.

## MVP assumptions

- Gym Admins record visits manually for active customers in active gyms. Walk-ins can be checked in. An assigned membership and payment are independent of attendance.
- A visit has the server’s check-in timestamp and the gym’s IANA timezone at the time of recording. PostgreSQL derives the local calendar date from those two values. An earlier visit keeps its original date and timezone when the gym changes its settings.
- One visit is allowed per gym, customer and local date. An open form carries the displayed date so an old form cannot accidentally check someone in after midnight or a timezone change. A second valid request for the same day gets an already-checked-in message.
- Admins can read historical visits for archived customers. Member self-service uses the current active customer link and active gym membership. Archiving or revoking access leaves the rows available to authorized Gym Admins.
- The log displays the customer’s current name and member number. Renaming a customer updates the display without rewriting the visit. Membership renewal and plan changes leave attendance independent.
- Check-out, date overrides, corrections, operator audit history, scanners, biometrics, billing, and automated attendance are deferred. Review retention and any future correction workflow before adding permissions for those operations.

## Database and activation

`20261201000100_attendance.sql` depends on the tenant foundation, Gym Settings, the composite member key from membership assignments, and the permanent-user identity helper in Phase 6A. The attendance primary key is `(gym_id, member_id, attendance_date)`, and its composite foreign key keeps the member in that gym. The index beginning with gym and date supports the daily log.

The public check-in RPC delegates to a private definer with a pinned search path and a no-login, non-bypass role. The writer reads only the tenant, eligibility and timezone columns it needs. It can insert only the gym, member and timezone and return the generated date. The authorization and eligibility checks use the existing permanent-user helper and a single insert snapshot. The database supplies the timestamp and handles concurrent duplicates.

Authenticated API sessions have attendance column-level reads only, with separate RLS policies for Gym Admins and linked Members. Anonymous, anonymous Auth, Trainer, suspended and revoked access stays closed. Ordinary roles have no direct attendance write grants. The public RPC is executable by authenticated users and rejects any caller without active Gym Admin access.

Before activation, verify the hosted migration order and executor permissions, keep `studio_private` out of the Data API’s exposed schemas and extra search path, and dry-run only the attendance migration. Verify the Data API can discover `public.attendance`, its foreign key, and `public.record_attendance` with the project’s exposure settings. Then test authorized and denied reads before approving a synthetic live check-in.

The integration suite uses a loopback Supabase fixture. `supabase/tests/database/attendance.test.sql` covers the database permissions, dates and writes. The existing native PostgreSQL concurrency runner also checks that a blocked duplicate returns the expected outcome after the winner commits.
