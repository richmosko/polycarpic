---
id: POLY-79i
title: Tooling: pre-push hook
status: done
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: implementation-lead
paths: [.githooks/pre-push, scripts/cairn/cairnlib/hooks_push.py, scripts/cairn/cairnlib/cli.py, scripts/cairn/cairnlib/guards.py, scripts/cairn/cairn.py, process/cairn/issues/POLY-79i.md]
stage: execute
estimate.cost_usd: "10.00"
estimate.gate_cycles: 2
actual.cost_usd: "1.3066"
actual.tokens: 10977593
actual.gate_cycles: 2
actual.wall_clock: 13
ratio: "0.13"
labels: [tooling]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

A pre-push hook that runs guard-push on every push to a feature branch, with seceng's conditions.

## Acceptance criteria

- [ ] A push whose commits stray outside their author's paths is refused, whoever pushes.
- [ ] Scope is read from origin's copy of the branch; a missing or stale copy in a linked worktree refuses.
- [ ] An agent author holding no issue on the branch is refused.
- [ ] A shared-config user name, a worktree-* ref and a non-fast-forward push to a feature branch are refused.
- [ ] Pushes to other branches, tags and deletes pass.