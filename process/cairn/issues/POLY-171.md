---
id: POLY-171
title: Operator reset of a second step
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: devops-engineer
labels: [auth, security, infra]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/171
created: 2026-11-29
updated: 2026-11-29
---

Stage 1 of POLY-169, merged as its own PR by the Principal's decision of 2026-11-29 (UTC 2026-11-30). POLY-169 makes a second step required for every account, so a person who loses their only method needs a working operator reset first. `polycarpic-ops cli user reset-mfa <email>` is refused by name today (INFRA §7.5); the database function `app.reset_second_step` and `poly_operator`'s EXECUTE on it already exist (POLY-89 R6, POLY-149), so this issue grants nothing new. Source: POLY-155's comment of 2026-11-22 (POLY-98 ruling §D1, M3) and its criterion "the owner is emailed when an operator resets their second step", which moves here.

## Acceptance criteria

- [x] seceng's review of the identity-check procedure (in person, or a call the operator places to a number they already had) is recorded, and INFRA §7.5 carries the procedure as reviewed. — process/cairn/reviews/POLY-171/seceng-conditions.md: §1 (review) and §4 (the text INFRA §7.5 carries); no test, compared by reading (verdict.md, criterion 1)
- [x] `polycarpic-ops cli user reset-mfa <email>` runs the app's reset on the box as a pass-through verb, `--staging` included; the other four refused verbs stay refused, and a test pins each. — tests/infra/ops/test_cli.py: test_reset_mfa_exact_argv_element_by_element_and_image_env, test_reset_mfa_with_staging_runs_in_polycarpic_staging, test_membership_remove_owner_stays_refused, test_entity_set_founder_stays_refused, test_secrets_rotate_stays_refused, test_secrets_init_stays_refused
- [x] The wrapper checks the email and the running images exactly as `user invite` does, and passes the app's exit code through (0 reset, 2 no such user, 1 otherwise). — tests/infra/ops/test_cli.py: test_both_verbs_refuse_the_same_emails_with_the_same_line, test_both_verbs_refuse_a_stopped_service_the_same_way, test_both_verbs_refuse_an_unpinned_image_the_same_way, test_reset_mfa_passes_the_apps_exit_code_through
- [x] The account's owner is emailed when an operator resets their second step; the reset still completes when the mail cannot be sent, and a test shows both. — tests/db/worker-mail-jobs.test.ts: "A4: with a failing mailer the reset stays committed and the row unsent with attempts 1 and status 502; a later working drain sends `Your second step was reset` to the stored address and marks it sent"
- [x] No grant changes: a test shows `poly_operator`'s grants are the same before and after. — tests/db/second-step-reset.test.ts: "A8: poly_operator, poly_worker and poly_govern hold exactly what they held before this issue (tables, columns, sequences, routines, schemas, memberships)"
- [x] SECURITY and INFRA say the same as the build. — process/cairn/reviews/POLY-171/verdict.md: criterion 6 (docs read against the code at 026a9611); no test

## Comments

### @team-lead — 2026-11-29

Feature started. Branch: `feature/poly-171-operator-second-step-reset`, cut from POLY-169's branch at e50a6dd2. Filed as its own issue, not as POLY-169a, because the finish and merge gates allow one PR per issue number. Sub-issues: 171a (seceng, plan), 171b (architect, plan), 171c (qa, execute), 171d (devops, execute), 171e (backend, execute), 171f (seceng, review); hand estimates total $36.

### @team-lead — 2026-11-29

Plan gate cleared: seceng's conditions `process/cairn/reviews/POLY-171/seceng-conditions.md` @ 06f9a7b3, the architect's ruling `process/cairn/reviews/POLY-171/ruling.md` @ f21ecdcd (conditions folded in by reference; no disagreement). Builder paths set from ruling R4. seceng's P1 (an enrolment code read out on the call) and P2 (recording how identity was checked) are put to the Principal; this loop builds neither.

### @team-lead — 2026-11-29

PR opened: https://github.com/richmosko/polycarpic/pull/171. Gates: seceng conditions 06f9a7b3; ruling f21ecdcd + addendum cd5b61b1; tests red 2596ab46 (+7fbd8962); build d361f123 (devops) and 4e721f41 (backend); seceng build review a696408b, approved; docs head 026a9611; verdict d6d04bf3, pass. CI by dispatch on 4e721f41: run 46345130279, 10/10 green. Head-match PASS. Finish gate: the cairn Python suite failed 4 in `test_otel_receiver_watchdog_attribution.py` in parallel and passed serially, 2017 OK (POLY-143). Not shown by any run: the verb on a real box, a real mail send.

### @team-lead — 2026-11-29

Validate passed; merging via PR #171 on the Principal's go-ahead (2026-11-30). Closing. PR CI on b6618cdf: run 46348194690, 10/10 green. P2 (recording how identity was checked) left out by the Principal (`process/DECISIONS.md`, 2026-11-30).
