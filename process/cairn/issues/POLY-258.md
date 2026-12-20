---
id: POLY-258
title: Viewer chart: empty line and locks
status: done
milestone: POLY-M2c
parent: null
blocked_by: []
assignee: null
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/268
created: 2026-12-19
updated: 2026-12-20
---

A viewer of a full chart sees the "start empty" page line and a lock on every income and expense row. The chart view treats any row the viewer cannot rename as a system row, so a viewer's chart reads as empty and locked.

## Acceptance criteria

- [x] A viewer of a chart that holds accounts sees no "start empty" line. — proved: view.test.ts "a viewer of a chart that holds accounts is not bare".
- [x] A viewer sees a lock only on the rows an owner sees one on. — proved: view.test.ts "the lock is read from the system row alone … never a group" (plant U4 red) and "the same muted rows as the owner" (plant U5 red).
- [x] An owner's chart is unchanged. — proved: view.test.ts owner pins ("marks the four groups by stored key") and "a viewer reads the same system rows as the owner".

## Comments

### @team-lead — 2026-12-19

Found at the POLY-243 design check (2026-12-20), same on main. A viewer of a full chart sees the "start empty" page line, and a lock on every income and expense row, 4000 Income included. Cause: `listOf` in apps/web/src/lib/accounts/view.ts marks a row as a system row when it cannot be renamed, and a viewer can rename nothing. Shots: frontend-243's temp/poly-243-built (shot 02).
