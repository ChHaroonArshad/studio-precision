# Quality backlog

| Priority | Item | Acceptance evidence |
| --- | --- | --- |
| P1 release | Managed Auth and recovery boundary | Before approval, run the ninth migration through the reviewed verified-TLS workflow. In disposable staging, verify actual signed recovery and TOTP claims, expired recovery, published Auth rate limits, ingress forwarding, and direct Data API permission parity. |
| P1 release | Staging and operator readiness | Exercise managed invitations and SMTP on controlled recipients, approve operator recovery and retention policy, and restore into a separate project with Auth, grants, audit and financial reconciliation evidence. |
| P1 verification | Automated browser workflow coverage | Add repeatable browser-level negative, interrupted, retry and reload coverage for each module. Exercise workflows against both managed Auth and PostgreSQL before production. |
| P2 security | Script-restricting CSP and telemetry | Rehearse report-only policy with partial prerendering, review origin forwarding, and check managed HSTS and redacted destinations. Restrict access to framework logs. |
| P2 performance | Representative load and plans | Capture execution plans with real-sized isolated data, API call counts, database timeout behavior, and route-level field p75 LCP, INP and CLS after rollout. Review report aggregation and per-request authorization round trips. |
| P2 accessibility | Full WCAG 2.2 AA evaluation | Cover focus order, accessible names, contrast in every state, 200% zoom on target browsers and manual testing with a screen reader. Verify every dense table, workout builder and mobile modal. |
| P2 design | Form contrast and mobile search | Raise the sampled 1.84:1 control-border contrast where the boundary identifies an input. Use a shorter Trainer search hint or a stacked action so it fits narrow phones. |
| P2 test maintenance | Separate shared fixtures by domain | Keep one suite command, move the large synthetic Auth and Data API helper into focused modules, and add a managed-provider contract suite. Compare the demo reporting fixtures with ledger seeds before using the two modules together to teach reconciliation. |
| P2 feature policy | Waitlists, retention and online payments | Keep them outside current workflows until the client approves queue rules, retention disposition, settlement policy, and integration scope. |
