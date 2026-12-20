---
id: POLY-254
title: Teammate memory writes refused
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: [tooling]
priority: P2
pr: null
created: 2026-12-18
updated: 2026-12-20
---

## Problem

In POLY-253 (2026-12-18) three of four teammates (backend-lead, frontend-lead, qa-engineer) could not save a lesson: the Write tool refused the main checkout's `.claude/agent-memory/<role>/` from inside a worktree. The copy of that folder inside a worktree is gitignored, has no `MEMORY.md`, and is deleted with the worktree. Each teammate handed its text to the lead, who may not place it without the Principal's word (a write a teammate was denied). One teammate's shell `echo` reached the shared index before the Write was refused, so the shell and the Write tool disagree on the same path.

seceng wrote into its worktree copy and the lead copied the file at teardown; that route worked.

## Acceptance criteria

- [ ] The cause is named: which setting or hook began refusing the shared memory path, and since when.
- [ ] One supported route for a teammate to save a memory is chosen with the Principal and written into the worktree protocol in every `.claude/agents/*.md`.
- [ ] The Write tool and the shell agree on that path: both allowed or both refused.
- [ ] The teardown steps in `/merge-pr` match the chosen route.
- [ ] A test or a recorded trial shows a teammate in a worktree saving a memory that survives teardown.

## Notes

Candidate routes: (a) teammates write in the worktree copy and the lead copies at teardown (works today, as seceng did); (b) allow the shared folder for teammates. Route (a) keeps the worktree boundary whole. Related: POLY-224 (shell-write gap), POLY-236.

## Comments

### @team-lead — 2026-12-20

Feature started. Branch: `feature/poly-254-teammate-memory-writes`.
