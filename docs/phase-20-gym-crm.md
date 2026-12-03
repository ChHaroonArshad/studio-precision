# Phase 20 · Gym CRM

Open **Leads & referrals** from the Gym Admin workspace. The pipeline shows the gym’s enquiries, follow-ups due, and the share of leads with completed trials that have converted. Search by lead name and filter by stage. The profile keeps contact information, staff assignment, possible duplicate matches, trials, member conversion, and an activity timeline together.

## Workflows and policies

- Only active Gym Admins in an active gym can read or change CRM records. Admins can assign an active Gym Admin or Trainer to follow up. Assignment gives Trainers no CRM or lead contact access. Assign a CRM follow-up to a Gym Admin when that person needs access to the record.
- Contact matching uses normalized email, international phone number, and name. Matches are prompts for human review. A contact already linked to a converted lead is blocked from another conversion. A same-name member can be linked explicitly or reviewed before creating a separate walk-in. Conversion writes the walk-in and linked lead in one transaction. It preserves the lead and cancels open follow-up tasks. Auth users, roles, membership terms, and billing remain independent.
- Due dates follow the gym timezone. Trial visits preserve the scheduled timezone and instant. An ambiguous local time requires an explicit earlier or later occurrence. A nonexistent time is rejected. Gym Admins can record check-in from two hours before the scheduled time on the same gym-local day, then complete the trial. A scheduled trial can be cancelled if plans change. The no-show action becomes available at the scheduled start. Trials use their own visit records.
- A due task supports one manually requested reminder. It goes to its assigned active Gym Admin or the initiating Admin and honours their existing in-app service preference. The notification contains generic copy and links to the queue. Lead contact details remain in the CRM. Recording a phone number or email grants no outreach consent.
- Active members can receive an opaque code for an active program. One attribution per lead can advance to a review after conversion. An Admin records an approval or decline with a reason. Approval grants one immutable, nonmonetary recognition point. There is no redemption workflow or conversion from points to money. Deactivating a program closes it to new codes and attribution while retaining older referrals.

## Database and operations

`20261203000600_gym_crm.sql` puts contact data, tasks, visits, programs, codes, referrals, points, and activity in private RLS tables. The two public invoker RPCs delegate to a non-login, non-bypass RLS role. The writer takes the existing tenant fence, rechecks the Gym Admin role, validates fields, and records the outcome by request and actor. Updates require the current lead revision. Ordinary roles have no direct access to these tables or to the points ledger. The read endpoint omits contact details in pipeline results and returns only the active gym’s records.

For a synthetic preview, set `STUDIO_TEST_POSTGRES_BIN` to a local PostgreSQL 17+ `bin` directory and run `node scripts/payment-lab.mjs --crm`. The lab prints the page URL and uses disposable PostgreSQL plus test Auth sessions for two gyms. Use `billing-admin@example.test` with the existing synthetic lab password from the [local lab instructions](phase-16-nutrition.md).

Before activation, confirm contact retention and erasure handling, the trial check-in window, the rules for shared contact information, and how recognition decisions can be corrected or reversed. CRM introduces no external delivery channel.

## Independent integration blockers

- Exercise Media requires a compatible native Storage staging environment, the private bucket and policy checks, and a scoped verifier connection. The upload flag stays gated pending native upload, authenticated playback, replacement, and revocation checks. [Exercise Media readiness](phase-18-exercise-media.md)
- Stripe requires an approved eligible merchant sandbox, account bindings, persisted consent, durable events and invoice reconciliation. The local protocol remains unwired, with no external charges or production activation. [Stripe readiness](phase-14b-stripe-subscriptions.md)
