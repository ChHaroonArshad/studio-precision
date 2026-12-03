# Phase 21 · Retention insights

Open **Retention insights** from the Gym Admin workspace for member follow-up, class demand, trainer workload, and lead trends. The reports use recorded activity. They suggest actions for an Admin to review and create no membership changes, messages, or financial entries.

## Evidence and thresholds

| Evidence | Rule |
| --- | --- |
| Visits | Compare the last 28 complete gym-local days with the preceding 28. Suggest a follow-up when the prior window contains at least two visits and the recent count is half that level or lower. |
| Workout participation | Count assignments scheduled in the recent window, with completion based on the recorded completion field. Ignore ended assignments. Suggest a review when at least two are unfinished. |
| Class participation | Count retained bookings for non-cancelled sessions that ended within the reporting window. Apply the same two-record baseline and half-volume rule to highlight a reduction in bookings. Class bookings measure reservations. |
| Renewal | Flag a current term ending within 14 days if there is no recorded term beginning on its exclusive expiry date. Link to the Member Profile for review. |
| Class demand | Divide retained bookings by historical session capacity. At least two completed sessions are needed for a high-demand suggestion at 85% or a low-demand suggestion at 35%. |
| Trainer workload | Count current primary assignments to active members and upcoming scheduled classes in the seven-day gym-local window. Admins review the assignments with their local context. |
| Lead trends | Display four complete seven-day periods using enquiry creation dates and audited conversion dates. The counts are independent of lead cohorts. The CRM pipeline provides the completed-trial conversion rate. |

The rules avoid labels about intent, health, or likelihood of leaving. Admins can inspect the evidence or switch to all active members. Each card links to the existing authorized workspace for the suggested review. No AI integration is used.

## Security and verification

`20261203000700_retention_insights.sql` adds a non-login, non-bypass RLS reader and one public invoker RPC. The reader gets a fixed set of source columns and RLS checks the active Gym Admin scope. CRM contributes aggregate creation and conversion counts. Workout prescriptions, contact details, financial records, and private measurements and nutrition data remain outside the report. Expensive reads share the existing reporting budget of 30 per minute per actor. The report performs no business-record writes.

Run `node scripts/payment-lab.mjs --retention` with the [disposable PostgreSQL configuration](phase-16-nutrition.md). The fixture prints a local preview URL and includes two synthetic gyms. Before activation, review the thresholds with the client and validate query latency on a representative large staging dataset.
