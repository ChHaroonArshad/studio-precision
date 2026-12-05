# Security Test Matrix

**Execution status:** no database or hosted attack scenario was executed in this audit. Static checks are explicitly labeled. For denied cases, expected result is no data/no mutation (or safe denial); actual result remains unverified unless stated.

| Scenario | Expected result | Actual result | Evidence | Status / action |
|---|---|---|---|---|
| Gym A Admin reads Gym B members | Deny/empty | Not executed | Tenant RLS and gym-scoped server authorization in local migrations/actions | PASS STATIC; execute pgTAP and API test |
| Gym A Admin updates Gym B membership | Deny; preserve row | Not executed | Tenant-scoped membership operations and RLS source | PASS STATIC; DB runtime unverified |
| Trainer reads currently assigned member | Allow only approved fields | Not executed now | Trainer assignment migration and portal query/action code | PASS STATIC; run authenticated integration test |
| Trainer reads unassigned member | Deny | Not executed | Assignment-scoped authorization code/policies | PASS STATIC; runtime unverified |
| Trainer reads after assignment revocation | Deny immediately | Not executed | Revocation fencing/lifecycle implementation | PASS STATIC; require DB and live-session regression |
| Member reads own linked records | Allow self only | Not executed now | Member identity resolution and self-read policies | PASS STATIC; run DB/API tests |
| Member reads another member | Deny | Not executed | Auth UID-derived identity and tenant policies | PASS STATIC; runtime unverified |
| Unauthenticated request accesses protected data | Deny/redirect | Not executed now | Auth guards and RLS design | PASS STATIC; test direct requests |
| Suspended gym user performs tenant operation | Deny | Not executed | Active-gym checks in authorization paths | PASS STATIC; runtime unverified |
| Ordinary user invokes platform operator function | Deny | Not executed | Private operator capabilities/MFA patterns | PASS STATIC; inspect effective hosted EXECUTE grants |
| Forged direct Server Action payload / gym ID | Deny; derive tenant from auth context | Not executed now | Server-side authorization and input validation patterns | PASS STATIC; direct-call integration test needed |
| Cross-gym private Storage object access | Deny | Not executed | Conditional `storage.objects` policies in `20261203000400_exercise_media.sql`; bucket unknown | UNVERIFIED; confirm bucket, policy and authenticated object tests |
| Anonymous Auth identity | Deny protected customer operations | Not executed now | Auth configuration disables anonymous sign-in locally; hosted setting unknown | UNVERIFIED hosted; execute dedicated test |
| Private helper Data API exposure | Not exposed | Not queried | Local design uses `studio_private`; hosted API schema unknown | UNVERIFIED; inspect dashboard and catalog |
| Restricted writer/function privilege escalation | Only exact operation; no broad role inheritance | Not queried | Role/grant patterns statically present | PASS STATIC; inspect role memberships and effective privileges hosted |
| Duplicate/concurrent business operations | One valid serialized result | No DB tests run | Constraints/transaction functions in migration code | UNVERIFIED; run concurrency suite on disposable PostgreSQL |

## Role boundaries to preserve

- **Platform operator:** explicit capability + fresh MFA; no default access to private tenant records.
- **Gym Admin:** active gym membership and active gym, only own tenant.
- **Trainer:** active trainer membership plus current member assignment; only approved training fields.
- **Member:** verified `auth.uid()` identity link, own customer records only, read-only where specified.
- **Anonymous/signed-out:** no protected data; no client-supplied role or tenant identifier may grant access.

This matrix is a test plan plus static evidence, not a claim that adversarial tests passed. Current hosted results are all unverified.
