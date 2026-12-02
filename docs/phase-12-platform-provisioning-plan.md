# Phase 12 platform provisioning plan

Phase 12 gives approved platform operators a way to set up a new Studio Precision gym and onboard its first administrator. The existing Super Admin screen is a development preview. Its UI can inform the new workspace, while the production routes will require separate platform authorization. Existing tenant roles and the account workspace continue to use the tenant membership model.

## Authorization and data model

| Actor | Platform capabilities | Tenant access |
| --- | --- | --- |
| Platform provisioning operator | Review provisioning requests, set up a gym and invite its first Gym Admin. Each capability has an explicit grant. | No access without a separate tenant membership. |
| Platform audit reviewer | Read operational audit events and their outcomes where explicitly granted. | No access through the platform role. |
| Tenant Gym Admin | Accept an invitation addressed to their verified account or manage an already authorized gym. | Existing active tenant membership controls access. |
| Trainer, Member, signed-out or anonymous user | No platform access. | Existing tenant authorization continues to apply. |

Use a private table for platform staff grants linked to permanent Supabase Auth identities. Keep grant, revocation, and expiry in the database to support immediate enforcement. Bootstrap the first grant through a reviewed administrative transaction. Changes to platform permissions require an authorized process with an audit record. The account UI derives platform availability from a verified server check. Tenant roles and editable user metadata confer no platform authority.

Require a verified permanent Auth session and MFA at assurance level `aal2` at both the server gate and the database entry point. Check capability and account state on every operation. Read the platform grant inside the privileged transaction so a previously issued token cannot carry access past revocation. Use a dedicated narrow database owner for each sensitive operation, locked search paths, explicit execute grants, and no inherited application write privileges. Keep private functions and tables outside the Data API. Any public wrapper must validate its caller and expose only the operation it serves. [Supabase Auth MFA](https://supabase.com/docs/guides/auth/auth-mfa)

Add private provisioning requests, invitation state, and an append-only audit trail. An audit event records the verified actor, capability, target gym, request ID, reason, timestamp, and sanitized outcome. A successful database state transition and its audit event commit together. Denials and external failures use separate sanitized events so a rollback cannot erase their evidence. Logs exclude secrets, tokens, and unnecessary personal details.

## Proposed workflow

1. **Create a provisioning request.** The operator provides the gym display name, normalized slug, timezone, currency, intended Admin email, and reason. The server validates input using existing gym setting rules. A single transaction checks platform authority and reserves the slug and request ID. Staff can retry the same request without creating a second gym.
2. **Stage the gym.** Use a private provisioning state and activate it only when the initial Admin accepts. Review the current `gyms.status` constraint before adding a state or using an existing inert state. Ensure ordinary tenant routes deny access throughout setup. No active Gym Admin membership exists yet.
3. **Deliver an invitation.** A trusted worker or an authorized Dashboard operator handles Supabase Auth. The first implementation can use the already approved manual Dashboard procedure and record its outcome against the request. If automated delivery is approved later, isolate the Auth admin credential in a worker and keep the signed-in application client unchanged. Use an outbox and a leased request to retry safely. Record uncertainty after a provider timeout and resolve the existing identity or invite before sending again. Handle confirmed existing accounts through a separate verified acceptance path. [Supabase Auth user invitations](https://supabase.com/docs/guides/auth/users)
4. **Accept and activate.** Use an approved callback origin and require a verified Auth identity whose confirmed address matches the intended recipient. Invitation proof is single-use, scoped to the request, revocable, and short-lived. Store a hash if a separate acceptance token is needed. Lock the request and pending gym. Create the profile if needed, assign exactly one initial Gym Admin, finalize the invitation, and activate the gym in one audited transaction. A repeat acceptance returns the completed result without changing roles.
5. **Recover interrupted work.** A rejected or expired invitation leaves the gym inaccessible. An authorized operator can replace the invite after reviewing any existing Auth identity. A failed database step rolls back its state and retains an actionable failure record. Any Auth identity already created remains auditable. Tenant grants never activate halfway through provisioning.

The initial platform UI should show only gym name, slug, readiness state, invitation state, and platform audit events within the operator's capabilities. Private customer records, tenant finance, support access, impersonation, and platform-wide tenant data exports remain outside this phase. Suspension and recovery controls need their own approved workflows.

## Implementation and verification order

1. Agree on the capability matrix and bootstrap procedure. Add and test private staff grants, audit events, and MFA checks before adding navigable platform routes.
2. Implement an idempotent provisioning transaction and Admin acceptance with synthetic local users. Cover slug conflicts, expired and reused proofs, mismatched confirmed addresses, revoked operators, tenants without an Admin, and races between two acceptances or retries.
3. Verify that authenticated Gym Admins cannot access platform routes or operations. Verify that a platform operator without tenant membership cannot reach Gym Admin or read tenant tables. Cover anonymous Auth and unauthenticated callers, `aal1`, forged metadata, no required MFA factor, private schema exposure, and routine tenant regressions.
4. Review the operator UI, keyboard and mobile states, explicit failures, and the sanitized audit trail. Rehearse requests, timeouts, reissue, and recovery with synthetic data on a separate staging environment. Confirm that public signup remains disabled.
5. Obtain separate approval for live migrations, the first platform staff grant, and the controlled invitation smoke test. Document the process to revoke platform capabilities and pause provisioning if audit or email delivery fails.

## Client decisions before implementation

- Identify who may provision gyms, review audits, recover MFA, and approve changes to platform staff. Decide whether a second operator must approve provisioning or role grants.
- Confirm how to establish the first Admin's authority to represent the gym, whether the recipient may use an existing account, acceptable invitation lifetime, and the process for reissue or replacing an owner.
- Confirm audit retention, operator visibility, and which invitation fields may be retained. Approve the redirect origin, sender, and email template before enabling live delivery.
- Confirm whether the initial release uses audited manual Auth invitations or a separately secured automation worker. Any later support access, suspension, or impersonation needs its own explicit approval.

The plan is ready for capability and provisioning policy review. Implementation begins after those decisions are approved.
