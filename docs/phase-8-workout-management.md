# Phase 8 workout management

The proposed migration is `20261201000300_workouts.sql`. It adds a gym exercise library, versioned templates, scheduled workouts, and append-only set logs. No earlier migration needs editing. The app uses the signed-in session for reads and writes. If the migration is absent, the workout pages report that setup is pending.

## Operating rules

- Active Gym Admins and Trainers can add exercises to a shared gym library. Only Trainers author templates and edit their own templates. Trainers can schedule a shared template for a member they currently train. Gym Admins can review and end their gym’s open workouts.
- Exercises are immutable in this release. Image selection accepts the approved bundled studio photograph or the Studio Precision fallback. The photograph illustrates the studio, while written cues describe the movement. YouTube demonstrations accept HTTPS watch or share links, store only the video ID, and open on request. The gym should approve rights and suitability before adding a reference.
- The scheduled date is a gym-local calendar date. The assignment retains the timezone used at scheduling. Logging opens on that date. One workout may be open per member per gym-local date. Later sessions on the same date are allowed after a workout is completed or ended.
- Scheduling copies the ordered prescription, media references, name, and notes. Replacing a workout ends the old assignment and appends a new one atomically. Existing logs and completed sessions remain readable as history. Editing a template changes future prescriptions only.
- A linked, active Member can record one result per prescribed set and completes the workout after every set is logged. Repeated identical requests are safe. Performed weight uses kilograms with up to two decimal places. Corrections, skipped sets, recurring schedules, rest timers, direct media uploads, and plan or payment integration are deferred.
- Trainers see history for members they currently train. Revocation, reassignment away, archival, or gym suspension closes Trainer access immediately. Restoring a Trainer role or archived member does not revive a closed Trainer relationship. Explicit reassignment is required. An eligible linked Member retains personal history when access is restored.

## Database access

All five tables enforce row-level security. The authenticated role gets scoped reads on the catalogue and workout views. It has no direct write privileges or access to request keys. Public RPC wrappers validate the caller with the existing permanent-user helpers and invoke a `NOLOGIN`, non-bypass role whose schema creation privileges are revoked after setup. That role can only update template content/revision and workout closure timestamps. It cannot rewrite workout snapshots or existing performance logs. Cross-tenant foreign keys bind every referenced exercise, template, member, and workout to the same gym.

Workout scheduling, ending, set recording, and completion use the existing tenant transaction fence alongside Trainer lifecycle changes. Unique keys prevent competing open assignments, duplicate request keys, replacement successors, and duplicate sets.

Before hosted activation, verify that the deployment executor can create and transfer ownership to the restricted role, the hosted Data API exposes `public` and keeps `studio_private` private, and the verified-TLS dry-run lists only the approved migration. Confirm the one-open-workout rule, all-sets completion requirement, Trainer access to the currently assigned member’s history, and media review process with the client.
