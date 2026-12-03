---
id: POLY-79f
title: Tooling: guards and commit hook
status: done
milestone: POLY-D
parent: POLY-79
blocked_by: []
assignee: implementation-lead
paths: [scripts/cairn/cairnlib/guards.py, scripts/cairn/cairnlib/worktree.py, scripts/cairn/cairnlib/branch.py, scripts/cairn/cairn.py, .githooks/**, scripts/cairn/check_feature_branch_invariant.py, scripts/cairn/worktree_root.py, scripts/cairn/cairnlib/cli.py, process/cairn/issues/POLY-79f.md]
stage: execute
estimate.cost_usd: "16.00"
estimate.gate_cycles: 2
actual.cost_usd: "1.8732"
actual.tokens: 13390445
actual.gate_cycles: 1
actual.wall_clock: 8
ratio: "0.12"
labels: [tooling]
priority: P2
pr: null
created: 2026-12-02
updated: 2026-12-02
---

The push and commit guards: per-commit rule with a clearer message, merge commits checked, the merge baseline, own-issue-file allowance, the done-flip check, role-name matching, hook scripts that find cairn in their own worktree.

## Acceptance criteria

- [ ] guard-push judges merge commits in both the touched and the added-file checks, and its message separates reverted-in-history files.
- [ ] guard-commit passes a conflicted merge of main, in a linked worktree too, and refuses a foreign header that is in neither parent.
- [ ] guard-push allows the assignee's own and sibling issue files, not the parent's or archived ones.
- [ ] guard-commit refuses a done-flip committed in a linked worktree.
- [ ] A git name that is not a role name is refused, so a suffixed author is no longer passed unchecked.
- [ ] The branch check reads lettered sub-issue branches.