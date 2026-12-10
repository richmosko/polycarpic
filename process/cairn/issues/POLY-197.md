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
updated: 2026-12-10
---

A page and flow for managing an entity's import rules in one place. POLY-191 lets a manager create a rule from a transaction in the review dialog and remove it there, and nothing more (Principal's decision 7, 2026-12-06, which asked for this page to be filed for a much later feature). Categories and tax tags on rules arrive with POLY-65.

## Acceptance criteria

- [ ] The page is designed first (ux-designer), with empty, loading and refusal states, desktop and phone.
- [ ] A manager lists every rule of an entity with what it matches, what it sets and how many pending transactions it matches now.
- [ ] A manager creates, edits and deletes a rule; a viewer reads the list and changes nothing.
- [ ] When several rules match one transaction, the page shows which wins and lets a manager change the order, if the order is user-set by then.
- [ ] Every rule change writes its audit event; seceng reviews the screen against SECURITY §4.2.1 before the ruling.

## Comments

### @team-lead — 2026-12-06

From POLY-191 (Principal's decision 9, 2026-12-06): rules created there match the payee exactly, so a bank payee that varies between charges ("SQ *COFFEE 1234", then "SQ *COFFEE 5678") needs a rule per variant until this page ships. This issue brings editable match text. seceng's conditions for browser-supplied text, given on POLY-191: the text is a substring of a real transaction's payee or typed under the same bounds, at least 4 characters with 3 letters or digits, literal matching only, the server shows how many pending transactions the rule would fill and asks for a second confirmation above 10, and the text is written to the rule's audit event.

### @team-lead — 2026-12-10

From POLY-65 (architect's build review): the Rules page's Bank categories list shows only categories some imported row has carried. Mapping a bank category before any row carries it has no screen.
