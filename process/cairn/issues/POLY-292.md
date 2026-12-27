---
id: POLY-292
title: DB suite before a PR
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

Two of the pilot's three red CI runs had one cause: the whole database suite had not run before the pull request (POLY-259, POLY-251). The work-issue Gotchas rule makes a second miss a script.

**Effort:** S.

## Acceptance criteria
- [ ] `/work-issue` runs one script before the review for any change under `packages/` or `tests/db`; on a machine where the suite is CI-only it dispatches a CI run on the branch and waits for the db jobs.
- [ ] The script refuses to pass on a red or missing run for the branch head; a test holds that.
- [ ] The two Gotchas lines it replaces are removed or marked as enforced.