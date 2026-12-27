---
id: POLY-294
title: SECURITY behind the sign-in pool
status: todo
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-26
updated: 2026-12-26
---

Found by the security reviewer's trial read of POLY-251's merged range (`process/cairn/reviews/POLY-293/trial.md`). No attacker use found in any of them; the document is behind the code.

**Effort:** S.

## Acceptance criteria
- [ ] C-87's "Tested by" names the text that still proves extended mode on the routing-pool handle (`SELECT 1; SELECT 2`), and says a text with a later transaction command is refused by the pool itself.
- [ ] A-31 states the pool's closed grammar and the hidden-command refusal, or points at ARCH §3.1c for it.
- [ ] Decide, and record, whether the pool should also refuse the setting forms of transaction control and `SET ROLE` / `SET SESSION AUTHORIZATION` (first-word visible today, not in the list).
- [ ] The refusal's message no longer carries the start of the refused text, or a reason it may is recorded.