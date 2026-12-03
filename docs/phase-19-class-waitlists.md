# Phase 19 · Class waitlists

Eligible Members can join a full class, see their queue position, and leave. When capacity is released, the database offers seats in the order eligible members joined. Each offer reserves one seat for up to 15 minutes, capped at the class start time. A reservation becomes a booking after the Member accepts. The booking and its history stay in the existing class system.

Class eligibility uses the existing active membership term on the session’s gym-local date. Ordinary bookings and waitlist changes share the tenant fence. Active bookings and held seats count against the same capacity, and a Member cannot hold both an active waitlist entry and an active booking for the class. Retries preserve one entry or booking.

Revocation, unlinking, archival, instructor unavailability, gym suspension, and session changes close affected entries or offers and preserve their history. Restored access requires a new join. Expired seats advance when an authorized interaction reconciles a session or the worker processes it. Eligibility is checked again before a seat can be offered or accepted. The existing session editing rules continue to protect booking history.

Offers use the in-app inbox and respect the Member’s service notification preference. Open offers and deadlines also appear in the class workspace. Gym Admins can view the named queue in a roster. Trainers see totals for their own sessions. No seat offers send external messages.

Run the authorized worker periodically in a reviewed environment using `node scripts/class-waitlist-worker.mjs`. Its verified-TLS connection URL is configured as `STUDIO_CLASS_WAITLIST_DATABASE_URL` on the server. Use a dedicated login that inherits only `studio_class_waitlist_worker`. The worker prints aggregate results, acquires a batch lock, and can be retried safely. No production schedule is configured automatically.

To preview the complete synthetic workflow locally, run `node scripts/payment-lab.mjs --class-waitlist` with the [disposable PostgreSQL setup](phase-16-nutrition.md). Use the two fixture Member accounts to cancel and accept the seeded one-seat class, then open its roster as Gym Admin or Trainer.

Before activation, confirm the offer window, worker frequency and ownership, queue retention, and whether trainers need named waitlist access.
