# Phase 17 · Member Progress

The protected Member portal accepts optional, dated measurements and member-defined goals. A goal can be edited, paused, completed, or hidden. It keeps the target, recorded progress, unit, and state for each visible revision. The recorded training charts use existing attendance and completed workout logs. Nutrition activity shows how many dates the Member logged during the same 28-day window.

Measurements are stored as decimal kilograms and centimeters. Pounds convert with a factor of 0.45359237 and inches with a factor of 2.54. The measurement form expects a method for a measured body-fat estimate. Goals are member-defined and tracked manually. No clinical interpretation or automated targets are produced.

Measurement and goal access requires the current linked Auth identity. A Member can separately share training activity and body measurements with the current assigned Trainer. Access follows both the current assignment and the member identity that consented. Ending the assignment, a role revocation, a replacement Auth identity, or a gym suspension prevents continued access. Goals, personal notes, and nutrition activity are private to the Member.

Ordinary operations use authorized RPCs and append revisions. Removing an entry hides it in the Member and Trainer views and in downloads. A private audit history remains. The Member can download the visible page as JSON through the protected Member route. Downloads use private, no-store responses. Confirm retention, destruction, and access-request procedures before production use.

To see synthetic data locally, use `node scripts/payment-lab.mjs --nutrition` with the disposable PostgreSQL setup in [the nutrition instructions](phase-16-nutrition.md). The lab prints the Member and Trainer progress URLs. The gym has a synthetic trainer assignment so sharing can be tried without touching hosted records.
