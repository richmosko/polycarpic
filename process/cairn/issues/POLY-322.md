---
id: POLY-322
title: Backup roster removal
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: []
priority: P3
pr: null
created: 2027-01-01
updated: 2027-01-01
---

The backup agent files under `.claude/agents/` are kept on the Principal's word (2026-12-31, "these agents are backup but not used in this flow"). When he says they go, what only they need goes with them. Carried from POLY-320, whose two criteria below were deferred here.

## Acceptance criteria

- [ ] On the Principal's word, the backup agent files under `.claude/agents/` are removed (not `mcp-broker`), and `retired-roles.txt` lists each removed role.
- [ ] `.claude/hooks/worktree_identity.py`, its test `tests/workflow/test_poly224_worktree_identity_hook.py`, the helpers only that test uses, and the names of both in `infra/ci/anchor.mjs`, `tests/ci/anchor.test.ts`, `tests/workflow` and `work-issue/references/guards.md` are removed with the agent files; SECURITY's identity control is removed or rewritten in the same change (a security read).
- [ ] The archive at `~/.claude/projects/-Users-mosko-Projects-polycarpic/memory-archive-2026-12-31/` is deleted on the Principal's word.
- [x] `process/STATE.md`'s Current Phase block no longer names a driver agent. This one is a doc update of its own and does not wait for the Principal's word. — process/STATE.md: `grep -c 'Driver agent' process/STATE.md` prints 0
- [ ] `ci_wait.py` names the workflow it waits for, or refuses when a second workflow runs on `pull_request` (a note from both POLY-320 reviewers); the metrics-folder scan's two newer spellings each get a plant.
