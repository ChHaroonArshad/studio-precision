# Operator setup and invitation email QA

Use this procedure after the named custodian, database approver, and staging or release operator have authorization for the exact project. The operator Auth identity is separate from Supabase Dashboard staff credentials. Prefer a dedicated operator identity with an organization-controlled address.

## Operator bootstrap

1. Confirm the approved project ref and app origin on both the Auth custodian and operator devices. Record the approved Auth user UUID and capability scope in the change ticket. A custodian creates or confirms the permanent account through the approved Auth workflow. The operator sets their own password through the secure provider flow.
2. Enroll TOTP in a custodian-approved local enrollment utility using that operator’s ordinary Supabase session and the project publishable key. The utility must keep the session in memory and support password and code input without logging them. The app’s `/platform` screen challenges a factor that has already been enrolled.
3. In the enrollment utility, sign in with `signInWithPassword`, call `auth.mfa.enroll({ factorType: "totp" })`, and show the returned QR code privately to the operator. Verify the returned factor ID with `auth.mfa.challengeAndVerify({ factorId, code })`. Require `auth.mfa.listFactors()` to list the verified TOTP and `auth.mfa.getAuthenticatorAssuranceLevel()` to report `aal2`. Close the utility and discard its in-memory session when done. QR images, TOTP seeds, access tokens, and one-time codes stay out of tickets, screenshots, shell history, and logs. [Supabase TOTP enrollment](https://supabase.com/docs/reference/javascript/auth-mfa-enroll) · [Challenge and verify](https://supabase.com/docs/reference/javascript/auth-mfa-challengeandverify)
4. The database custodian uses a separately approved verified-TLS administrative session as the owner of `studio_private.platform_operator_maintenance`. Confirm `current_user`, function ownership, the approved project, and the exact user UUID before writing. Use the private maintenance operation in one transaction. Replace the example UUID and ticket with the approved identifiers. The example capability set is for a provisioning operator. Add `gym_status` or `audit` only when approved.

   ```sql
   begin;
   select studio_private.platform_operator_maintenance(
     '00000000-0000-4000-8000-000000000001'::uuid,
     'bootstrap',
     array['overview', 'provision'],
     'OPS-APPROVED'
   );
   commit;
   ```

5. Verify exactly one intended grant and the corresponding `operator_bootstrapped` audit event. In a clean browser, confirm the operator is denied privileged views at `aal1`, then verify the six-digit authenticator challenge and authorized actions at `aal2`. Complete this challenge after the grant. The operator MFA migration requires a signed TOTP event after the grant cutoff. Check that a tenant-only Admin still has no platform access and that the platform identity has no implicit tenant role.

Stop if identity proof is incomplete, TOTP enrollment is unverified, the capability scope differs, or an older grant exists. Check the grant and audit event after any ambiguous result before attempting another action.

## Recovery and emergency revocation

1. Suspend platform access first with the same private operation using `'revoke'`, `null::text[]`, and the approved incident ticket. Verify that the signed-in operator’s next request is denied and that an `operator_revoked` event exists.
2. Have the Auth custodian verify the operator out of band, revoke refresh sessions through the approved Auth workflow, and remove compromised factors. The app’s ordinary sign-out is device-local. For a suspected compromise, prefer a newly verified operator identity with a separately approved grant and keep the old grant revoked.
3. To recover the same identity, keep the grant revoked until all access tokens issued before the verified session revocation have expired. Allow for issuer clock skew and use the longest applicable expiry setting. Refresh-token revocation alone leaves unexpired access tokens valid. Enroll and verify a replacement factor, then invoke the private operation with `'recover'`, the newly approved capability array, and the incident ticket. Verify a new TOTP challenge after recovery and check the `operator_recovered` audit record. The database rejects the prior TOTP event even if Auth refreshes its access token. [Supabase session expiry and revocation](https://supabase.com/docs/guides/auth/signout)

If any step fails or token expiry cannot be confirmed, keep the original grant revoked and escalate to the designated recovery approver.

## First Gym Admin invitation

1. Confirm the intended recipient's authority and email through the approved client contact. An operator with `provision` opens **Platform → Prepare a gym** in a verified `aal2` session. Enter the approved gym name, identifier, timezone, currency and recipient email. Select the approved status after acceptance. Verify the gym is staged and remains inaccessible to tenant users.
2. Copy the exact application invitation URL from **Open invitation link** in the gym's invitation panel. If the recipient needs an Auth identity, the Auth custodian sends one invite from the same Supabase project's Users screen, using the verified sender and template. Send the app link separately to the controlled recipient using the approved channel. For a confirmed existing user, send the app link and have them sign in. Never send a password or ask the recipient to forward an Auth code.
3. The intended recipient accepts in the application. Confirm the gym reaches its approved status, only the intended first Admin is assigned, and the acceptance appears in platform audit history. After activation, the Admin configures opening hours. If delivery or authorization fails, inspect both invitation states before cancellation or reissue.

## Staging email QA script

**Execution gate:** Record the approved isolated Supabase staging ref and app origin, synthetic gym label, controlled test mailbox, and sender. Require a ref distinct from Gym-Management `doudsjfajxbpdpnxawkb` and production. Verify matching staging settings, custom SMTP, sender ownership, allowlisted redirects, delivery rate limits, and disabled public signup. Use separate staging credentials and restrict recipients to controlled mailboxes. [Supabase SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp)

Use **Authentication → Users → Send invitation** on the approved staging ref for a new Auth identity. Configure the staging Invite user template to display `{{ .Token }}` rather than requiring a clickable verification link. Deliver the application’s exact `/platform/join/[invitationId]` link privately to the same recipient. The code goes into the app's form and remains outside URLs, recordings, and tickets. An existing confirmed recipient signs in through the usual flow and reopens the application link. [Supabase invite templates](https://supabase.com/docs/guides/auth/auth-email-templates)

| Check | Procedure and required result |
| --- | --- |
| Delivery | Prepare one app invitation in the synthetic gym. Send one Auth invite from the staging dashboard. Confirm the sender, inbox delivery, and expected template. Record send and receive times and the sanitized provider status. |
| Wrong account and invalid code | First open the link while signed in as a different confirmed identity. Acceptance must fail. Sign out and enter an intentionally invalid Auth code. The app must show a safe error and leave the gym staged. |
| New recipient | In the intended mailbox, use the app link and enter the valid code privately. Accept as the intended account. Verify exactly one active first Gym Admin membership, correct gym status, and one acceptance event. |
| Existing recipient and replay | In an independently prepared fixture with a confirmed identity, reuse the normal sign-in flow. Replay an accepted application link and verify that it adds no membership or audit event. |
| Expiration, cancellation, and reissue | Use separate synthetic invites. Test an expired Auth code, an expired application invitation, and a cancelled application invitation. Each must leave the gym staged. Reissue through the platform workspace and confirm the old invitation stays unusable. |
| Interrupted delivery | If the provider reports failure, inspect the attempt and the Auth account state before resending. Check that the app invitation is still pending or staged as expected. A partially created Auth identity must confer no tenant access. |

Capture redacted screenshots, timing, invitation state and event counts. Stop on delivery to an uncontrolled mailbox, a project mismatch, or any unexpected activation. Preserve the staging evidence and use the approved cancel/reissue process. Actual managed SMTP and invitation delivery are pending execution.
