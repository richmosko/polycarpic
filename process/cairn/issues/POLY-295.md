---
id: POLY-295
title: DB gate: run shows its base
status: backlog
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

Kept limit of POLY-292 (`process/cairn/reviews/POLY-292/review.md`). `db_gate.py` passes when every `db` shard is green in the newest CI run on the pushed head. A run started by hand on that head with a late `base` input can select one database area and run fewer files, and still show three green shards: the run does not show which base it used, so the script cannot tell.

**Effort:** S.

## Acceptance criteria
- [ ] A dispatched `ci.yml` run shows its base where `gh` can read it (the run name, or an output of the `changes` job).
- [ ] `db_gate.py` refuses a run whose base is not the branch's merge base with `origin/main`, with a test and a planted fault.
- [ ] `risk.py` calls the `ci.yml` change high (box); the Principal's merge word.