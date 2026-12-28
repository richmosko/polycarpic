---
id: POLY-298
title: Staging poll handed an old build
status: backlog
milestone: POLY-D
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---

On 2026-12-27 at 10:35Z the staging box's deploy poll was handed the 25 December build of `1fe0070` (run 51813387848, never rerun) as the latest green `main` build, and refused it: `deploy staging stopped: not-newer`, status RED. The refusal was right; the question is why an old run was offered as newest. The next healthy deploy cleared it (2026-12-28 05:53Z, `5944323`).

Not known: whether the list the poll reads is ordered by a time that a late-finishing job can move, or whether GitHub returned it out of order once.

**Effort:** S to find, unknown to fix. Reading the box needs the Principal's `ssh-add` and go-ahead.

## Acceptance criteria
- [ ] The cause is found and written here: which call returned run 51813387848 as newest, and why.
- [ ] Either the poll is fixed with a test that feeds it that answer, or the case is recorded as an outside fault the `not-newer` refusal already handles, with the status going back to green by itself.
