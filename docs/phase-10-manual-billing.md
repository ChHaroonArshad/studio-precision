# Phase 10 manual billing

The local migration is `20261202000200_manual_billing.sql`. Gym Admins use `/gyms/[gymId]/admin/billing` and Members use `/gyms/[gymId]/member/billing`. Each authorized payment or reversal has a receipt at the corresponding `/billing/[entryId]` route.

- The app derives each obligation from an existing membership term's original price and currency. A term is outstanding until its first net payment, partially paid while its net payments are positive but below its price, and paid when net payments equal its price.
- Admins record verified cash or bank transfers against a term. Bank transfers require a reference. The ledger uses integer minor units and rejects excess precision, zero amounts, overpayments, and duplicate requests. Dates reflect when the entry was recorded in the gym timezone.
- A full reversal appends an equal linked entry with a reason and a new receipt number. The original receipt stays visible and links to the reversal. An Admin can then record a corrected payment. This MVP keeps receipts unique per gym and preserves staff identity in the ledger. Internal notes are visible to authorized Admins.
- The database derives customer ownership from the selected tenant term and staff identity from the authenticated session. Row-level security limits Member reads to the active linked customer. Trainers have no billing access. The ordinary API roles have no direct ledger grants.
- The ledger records payments settled outside the app. Payment collection, tax invoicing, partial reversals, external refund submission, credits across terms, and bank reconciliation are deferred. Confirm the client's receipt format and retention rules before hosted activation.
