---
id: POLY-257
title: Equity name per entity type
status: backlog
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: null
labels: []
priority: P3
pr: null
created: 2026-12-19
updated: 2026-12-20
---

The 3000 top level reads "Equity" on every template. An accountant's statements use a different term per entity type, so each template should name it through a label row, with stored rows renamed only where they still read "Equity".

## Acceptance criteria

- [ ] 

## Comments

### @team-lead — 2026-12-19

From POLY-243 Decision 2 (2026-12-19): the 3000 top level stays "Equity" on every template for now. This issue is the finished-app form: a name per entity type through template label rows (the 0060 mechanism), for example Trust "Trust principal", Corporation "Shareholders' equity", with a guarded rename of stored rows that still read "Equity". Options are in process/cairn/reviews/POLY-243/options.md section 3. Not scheduled.
