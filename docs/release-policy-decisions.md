# Studio Precision client decision sheet

All decisions below are **awaiting client approval**. Approve the behavior or record a replacement rule and its owner in the release ticket.

| Decision | Implemented behavior | Client decision |
| --- | --- | --- |
| Class seats after loss of access | Member revocation, archival, or unlinking releases active seats for future, uncancelled sessions. The original reservation and reason stay in history. Restoration requires a new booking. | Approve automatic release and decide whether staff should notify affected members. |
| Daylight-saving changes | A repeated gym-local time requires the earlier or later occurrence. A nonexistent time is rejected. A session that crosses a clock change and would alter its wall-clock duration is rejected. Saved sessions retain their UTC instants. | Approve this scheduling rule and how teams will communicate time changes. |
| Membership obligations | Membership history alone creates no debt. A Gym Admin confirms the stored amount in **Unbilled terms**. An existing ledger entry preserves the related obligation from its first recorded payment date. Confirmation generates no payment or receipt. | Approve who may confirm an obligation, the evidence they must have, and whether any legacy terms should be separately reconciled and approved. |
| Reversals and refunds | An authorized Gym Admin can record one full reversal with a reason. The original payment and receipt remain. The entry records a confirmed offline correction. | Approve who can authorize a full reversal and how staff verify the actual refund or correction. Decide whether partial refunds or write-offs should be added later. |
| Record retention | Receipts, bank references, invitation records, and platform audit events remain stored. An invitation can become unusable through expiry or cancellation. | Set a separate retention period, read-access policy, and approved disposition procedure for each record type. Identify how holds and exceptions are handled. |
| Operator access and recovery | Platform capabilities are separate from tenant roles. A current grant, a permanent confirmed identity, and verified TOTP with an `aal2` session are required. Bootstrap, revocation, and recovery are audited. | Name the provisioning and suspension operators, audit reviewers, database and Auth custodians, and recovery approvers. Decide where dual approval is required and who can authorize exceptions. |
| Invitation delivery | A new recipient uses an Auth invitation code and accepts the matching application invitation. Its lifetime defaults to 48 hours. Auth codes expire separately. | Approve the invitation lifetime, sender, template, reissue process, and the person who confirms the first Gym Admin’s authority. |

Record the client approver, date, decision for each row, and any work required before launch. Financial records stay under the existing append-only policy until a separate retention or correction procedure is approved.
