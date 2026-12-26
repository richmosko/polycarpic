---
id: POLY-287
title: install.sh: review follow-ups
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: [infra, security]
priority: P3
pr: null
created: 2026-12-25
updated: 2026-12-25
---

Two notes from the trial review of POLY-269's build commit (`process/cairn/reviews/POLY-279/trial.md`). Both fail closed today: the worst outcome is a refusal on the box.

## Acceptance criteria
- [ ] A hash tool that prints 64 hex characters and exits non-zero stops the run before any ssh, with a test that fails without the check (ruling 2 of `process/cairn/reviews/POLY-269/ruling.md`).
- [ ] An `install_box.py` killed by a signal reaches the operator with the same exit code as before POLY-269 (128+N), with a test (ruling 11).
