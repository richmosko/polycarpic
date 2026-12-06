---
id: POLY-199
title: Split entries inline
status: backlog
milestone: POLY-1.0
parent: null
blocked_by: [POLY-191]
assignee: null
labels: [import, design]
priority: P3
pr: null
created: 2026-12-06
updated: 2026-12-06
---

Show a saved split entry's lines inline on the For review list, so it can be posted with the same one-click flow as a one-line draft (Principal's request, 2026-12-06, filed for a much later feature).

A split entry is a multi-line journal entry over one imported transaction: one locked bank line plus two or more of the manager's lines (POLY-191 decision 13).

## Why POLY-191 does not do this

POLY-191 decision 14: a saved draft with more than one manager's line posts only from the review dialog. The list shows one account per row, so a second manager using inline Post or Post selected could post lines they never saw, under their own name (seceng's Q6, conditions addendum 7).

## What this issue must hold to

- One-click and bulk posting of a split is allowed only where every line (account, side, amount, memo) is on screen in the row before the click. A "Split, 3 lines" label with a total is not enough.
- A collapsed row is not eligible: expanded lines, or the dialog.
- seceng re-rules decision 14's condition and its wrong-build tests before any build; the Principal decides whether Post selected takes split rows at all.
- The server check that refuses a multi-line row outside the dialog is replaced, not just removed: it needs something that still ties the post to what was shown (the draft version over its lines already does this for staleness).

## Open at design time

- The row layout for two to fifty lines, on desktop and phone.
- Whether a grouped entry (several bank transactions) gets the same treatment, once grouped entries can be saved.
