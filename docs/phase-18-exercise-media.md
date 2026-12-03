# Phase 18 · Private exercise media

An active Gym Admin or Trainer can open **Manage media** from a gym exercise. The library keeps an exercise photo, thumbnail, and optional short clip. An upload requires a written movement description and a source with usage rights. Gym Admins may manage the gym’s assets. Trainers may change their own media slots. Approved versions are captured when an exercise enters a new workout assignment. Replacing or archiving media preserves historical workout references and leaves approved images and YouTube links available.

The upload accepts non-interlaced RGB or RGBA PNG files up to 2 MiB and fast-start H.264 MP4 files up to 4 MiB and 30 seconds, with optional AAC audio. It checks the filename, file structure, dimensions, and bounded decoded PNG size. MP4 validation checks the container, codec records, duration, and local data references. Video is not transcoded on the server. Workout playback has controls, written cues, and no autoplay.

## Authorization and storage

The database reserves a unique tenant and exercise path. A normal signed-in Staff session uploads to that immutable reservation. The Next.js server verifies the bytes that Storage actually retained. Only a separate least-privilege database connection can acknowledge verified bytes. Members can read verified assets linked to their own authorized workout. The app rechecks authorization on every media request, serves private no-store responses, and does not issue bearer URLs. The bucket must reject public access, other object operations, and signed uploads. Storage RLS helpers distinguish upload and authenticated download from URL signing. [Supabase access control](https://supabase.com/docs/guides/storage/security/access-control)

The migration installs Storage policies when a compatible Storage schema is present. The app remains gated until Storage and the restricted verifier are configured. PostgreSQL-only rehearsal and UI tests do not prove the native Storage protocol.

For a disposable PostgreSQL preview, run `node scripts/payment-lab.mjs --exercise-media-preview` with the [local lab setup](phase-16-nutrition.md). It prints authorized Admin and Trainer URLs and keeps uploads disabled.

## Activation requirements

1. Use an isolated local or staging Supabase environment with native Storage. Apply the reviewed migration there and create the private `studio-exercise-media` bucket with a **4 MiB maximum** and exactly `image/png` and `video/mp4` as allowed content types.
2. Verify the operation-aware policies, including denial of signed URLs, direct overwrites, deletion, and uploads to arbitrary paths. Confirm standard upload and authenticated download against the Storage version that will be deployed.
3. Provision a separate database login that inherits only `studio_exercise_media_verifier`. Provide its verified-TLS connection URL privately to the server as `STUDIO_EXERCISE_MEDIA_DATABASE_URL`. Keep this setting server-side. Do not use a service-role credential.
4. Enable `STUDIO_EXERCISE_MEDIA=1` only after those checks. Test upload retry, playback, archival, revocation, and a historical workout after media replacement. Check the actual platform’s request-body limit permits the configured maximum.

Each tenant starts with 64 reserved slots, a worst-case allowance of 256 MiB even when an uploader abandons a file or submits a smaller declared size. Expired reservations cannot be used to upload or publish. They count toward the limit until a separately authorized retention workflow removes their object and metadata. No ordinary action deletes workout media. Confirm retention and cleanup rules before activation. Monitor storage consumption and playback traffic. Clips are served through the app, and byte-range playback can require repeated bounded downloads from Storage.
