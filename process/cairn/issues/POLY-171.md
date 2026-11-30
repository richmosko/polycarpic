---
id: POLY-171
title: Operator reset of a second step
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: []
assignee: devops-engineer
labels: [auth, security, infra]
priority: P1
pr: null
created: 2026-11-29
updated: 2026-11-29
---

Stage 1 of POLY-169, merged as its own PR by the Principal's decision of 2026-11-29 (UTC 2026-11-30). POLY-169 makes a second step required for every account, so a person who loses their only method needs a working operator reset first. `polycarpic-ops cli user reset-mfa <email>` is refused by name today (INFRA §7.5); the database function `app.reset_second_step` and `poly_operator`'s EXECUTE on it already exist (POLY-89 R6, POLY-149), so this issue grants nothing new. Source: POLY-155's comment of 2026-11-22 (POLY-98 ruling §D1, M3) and its criterion "the owner is emailed when an operator resets their second step", which moves here.

## Acceptance criteria

- [x] seceng's review of the identity-check procedure (in person, or a call the operator places to a number they already had) is recorded, and INFRA §7.5 carries the procedure as reviewed.
- [x] `polycarpic-ops cli user reset-mfa <email>` runs the app's reset on the box as a pass-through verb, `--staging` included; the other four refused verbs stay refused, and a test pins each.
- [x] The wrapper checks the email and the running images exactly as `user invite` does, and passes the app's exit code through (0 reset, 2 no such user, 1 otherwise).
- [x] The account's owner is emailed when an operator resets their second step; the reset still completes when the mail cannot be sent, and a test shows both.
- [x] No grant changes: a test shows `poly_operator`'s grants are the same before and after.
- [x] SECURITY and INFRA say the same as the build.

## Comments

### @team-lead — 2026-11-29

Feature started. Branch: `feature/poly-171-operator-second-step-reset`, cut from POLY-169's branch at e50a6dd2. Filed as its own issue, not as POLY-169a, because the finish and merge gates allow one PR per issue number. Sub-issues: 171a (seceng, plan), 171b (architect, plan), 171c (qa, execute), 171d (devops, execute), 171e (backend, execute), 171f (seceng, review); hand estimates total $36.

### @team-lead — 2026-11-29

Plan gate cleared: seceng's conditions `process/cairn/reviews/POLY-171/seceng-conditions.md` @ 06f9a7b3, the architect's ruling `process/cairn/reviews/POLY-171/ruling.md` @ f21ecdcd (conditions folded in by reference; no disagreement). Builder paths set from ruling R4. seceng's P1 (an enrolment code read out on the call) and P2 (recording how identity was checked) are put to the Principal; this loop builds neither.
