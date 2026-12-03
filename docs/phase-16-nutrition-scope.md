# Phase 16 proposed scope

Build a private workspace for member nutrition plans and meal logging. Start with gym-authored plan templates and individual assignments from an authorized trainer, plus a member view for their current plan and food log. Keep revisions so a trainer and member can see which plan was active on a date. Let members review and correct their entries, and make units explicit.

- Establish who may author and review a plan, how trainer access ends on reassignment, and which members can share an entry. Enforce those rules in tenant-scoped database policies. Gym-wide reports can use operational aggregates where the client approves them.
- Agree on the MVP data set before migration, including meal timing, serving units, optional meal preferences, and whether manually entered nutrition values are needed. Define the permitted handling of dietary restrictions and other sensitive information. Keep meal content and personal details out of notifications.
- Use synthetic fixtures for assignments, revisions, meal entries, and permission tests. Verify that unauthorized trainers and other tenants cannot read or modify a plan. Cover withdrawal, reassignment, gym suspension, and protected sessions.
- Defer automatic dietary recommendations, clinical assessment, nutrition provider integrations, and claims about nutritional accuracy until product scope, appropriate review, and data sourcing are approved.
