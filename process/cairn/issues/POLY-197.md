---
id: POLY-197
title: Rules management page
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-191, POLY-65]
assignee: null
labels: [rules, design]
priority: P3
pr: null
created: 2026-12-06
updated: 2026-12-06
---

A page and flow for managing an entity's import rules in one place. POLY-191 lets a manager create a rule from a transaction in the review dialog and remove it there, and nothing more (Principal's decision 7, 2026-12-06, which asked for this page to be filed for a much later feature). Categories and tax tags on rules arrive with POLY-65.

## Acceptance criteria

- [ ] The page is designed first (ux-designer), with empty, loading and refusal states, desktop and phone.
- [ ] A manager lists every rule of an entity with what it matches, what it sets and how many pending transactions it matches now.
- [ ] A manager creates, edits and deletes a rule; a viewer reads the list and changes nothing.
- [ ] When several rules match one transaction, the page shows which wins and lets a manager change the order, if the order is user-set by then.
- [ ] Every rule change writes its audit event; seceng reviews the screen against SECURITY §4.2.1 before the ruling.
