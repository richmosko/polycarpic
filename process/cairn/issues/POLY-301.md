---
id: POLY-301
title: Five drawings show the old picker
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---


POLY-289 redrew `chart-templates.html` and `account-move.html` to the tree picker the app builds (`apps/web/src/lib/accounts/CategoryPicker.svelte`). Five other drawings under `docs/DESIGN/styled-screens/` still show the earlier flat picker: `contra-accounts.html`, `correct-imported.html`, `custodial-feeds.html`, `journal-entry.html`, `linked-entries.html`.

## Acceptance criteria

- [ ] Each of the five drawings shows the tree picker in every state that opens an account picker, with closed fields showing the name without the number.
- [ ] Each redrawn state is looked at in a browser at desktop and phone width, and the looks are recorded on the issue.
