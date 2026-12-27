---
id: POLY-293
title: Second security reviewer
status: todo
milestone: POLY-S
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-26
updated: 2026-12-26
---

Condition of the POLY-280 decision. With the roster retired, a change the risk script calls high on the auth, tenancy, ledger, migrations, secrets or imports surface has one fresh reviewer and no security role.

**Effort:** M.

## Acceptance criteria
- [ ] A security skill holds the review knowledge of `.claude/agents/seceng.md` (controls catalog use, threat questions per surface).
- [ ] For a `high` answer naming the auth, tenancy, ledger, migrations, secrets or imports surface, `risk-review` starts two fresh read-only reviewers on Fable: the general one, and one briefed only from the security skill and SECURITY.
- [ ] `review.md` records both reads; the merge question names both results. A test holds the rule's sentences.
- [ ] The roster is not retired (POLY-283) before this is done.
- [ ] The interim sentence ("Until POLY-293 lands") in `risk-review` and `tests/workflow/test_poly280_interim_security_read.py` are removed in the same change.