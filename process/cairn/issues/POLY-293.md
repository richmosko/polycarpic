---
id: POLY-293
title: Second security reviewer
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/295
created: 2026-12-26
updated: 2026-12-26
---

Condition of the POLY-280 decision. With the roster retired, a change the risk script calls high on the auth, tenancy, ledger, migrations, secrets or imports surface has one fresh reviewer and no security role.

**Effort:** M.

## Acceptance criteria
- [x] A security skill holds the review knowledge of `.claude/agents/seceng.md` (controls catalog use, threat questions per surface). — tests/workflow/test_poly293_security_reviewer.py: SecuritySkill (eight tests); live trial in process/cairn/reviews/POLY-293/trial.md
- [x] For a `high` answer naming the auth, tenancy, ledger, migrations, secrets or imports surface, `risk-review` starts two fresh read-only reviewers on Fable: the general one, and one briefed only from the security skill and SECURITY. — tests/workflow/test_poly293_security_reviewer.py: test_risk_review_starts_the_second_reviewer_for_a_high_change_on_a_security_surface, test_the_brief_exists_names_the_skill_and_the_doc_and_gives_no_other_checklist, test_the_first_reviewer_has_no_edit_tools_so_neither_has_the_second; tests/workflow/test_poly291_reviewer_model.py: test_the_pilot_reviewer_of_a_high_change_is_started_on_fable
- [x] `review.md` records both reads; the merge question names both results. A test holds the rule's sentences. — tests/workflow/test_poly293_security_reviewer.py: test_both_reads_are_recorded, test_the_merge_question_names_both_results, test_the_merge_step_itself_refuses_a_stale_read
- [x] The roster is not retired (POLY-283) before this is done. — tracker: POLY-283 `blocked_by` names POLY-293
- [x] The interim sentence ("Until POLY-293 lands") in `risk-review` and `tests/workflow/test_poly280_interim_security_read.py` are removed in the same change. — tests/workflow/test_poly293_security_reviewer.py: test_the_interim_rule_and_its_test_are_gone

## Comments

### @team-lead — 2026-12-26

Plan (`/work-issue`). Premise checked: `.claude/agents/seceng.md` holds little review method of its own (principles, the doc rules, roster mechanics); the review knowledge is in SECURITY itself (threat model by trust boundary, 69 controls with "Lives at", 47 accepted risks). So the skill teaches how to read a change against SECURITY and carries the agent file's principles.

Criteria and proof (`tests/workflow/test_poly293_security_reviewer.py` unless said):
1. A skill `security-read`: how to find the controls and accepted risks a change touches, attacker questions for each of the six surfaces, the answer shape, and `assets/security-brief.md`. Proof: the skill's files and section anchors exist; each surface has its questions.
2. `risk-review` author step 2 starts a second fresh read-only reviewer on the same model, given only that brief, for a `high` answer naming one of the six surfaces. Proof: the sentence held whole. A live trial: the security reviewer run on POLY-251's merged range, its answer in `reviews/POLY-293/trial.md`.
3. `review.md` records both reads; `/work-issue` step 6 names both results. Proof: both sentences held.
4. POLY-283 stays blocked by this issue until it merges (tracker).
5. The interim sentence and `test_poly280_interim_security_read.py` are removed, with the guard's pass-through entry for that file.

Decisions:
- The skill is named `security-read`: `security-review` is a built-in skill's name.
- The second reviewer is the `Plan` agent type (no edit tools), never the `seceng` agent, which has them.
- Neither reviewer sees the other's answer; the author records both.
- The security brief does not load `risk-review`: the criterion says briefed only from the security skill and SECURITY, so the answer shape is repeated in the skill.

Expected risk: high (gate). The change is to the review rules, not to one of the six surfaces, so one reviewer on Fable and the Principal's merge word.
Estimate: 60 minutes, about $12.

### @team-lead — 2026-12-26

PR opened: https://github.com/richmosko/polycarpic/pull/295. Closes when it merges.
