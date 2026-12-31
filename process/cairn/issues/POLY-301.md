---
id: POLY-301
title: Five drawings show the old picker
status: in-progress
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-31
---


POLY-289 redrew `chart-templates.html` and `account-move.html` to the tree picker the app builds (`apps/web/src/lib/accounts/CategoryPicker.svelte`). Five other drawings under `docs/DESIGN/styled-screens/` still show the earlier flat picker: `contra-accounts.html`, `correct-imported.html`, `custodial-feeds.html`, `journal-entry.html`, `linked-entries.html`.

## Acceptance criteria

- [ ] Each of the five drawings shows the tree picker in every state that opens an account picker, with closed fields showing the name without the number.
- [ ] Each redrawn state is looked at in a browser at desktop and phone width, and the looks are recorded on the issue.

## Comments

### @team-lead — 2026-12-31

Plan (work-issue, one session; the `design` skill's first use on a real screen issue, owed on POLY-282).

Premise checked against the tree: the five drawings hold 13 open account pickers in 13 states, all in the earlier flat markup (`combo-pop` with no `pk-` rows), and 193 closed fields that show a number before the name. The app opens `CategoryPicker` on every one of these pages (`EntryLines`, `AdjustDialog`, `CorrectImportDialog`, `LineGrid`, `QuickCategory`, `BankView`, `AddDialog`).

Criteria and proof:
1. Each of the five drawings shows the tree picker in every state that opens an account picker, with closed fields showing the name without the number: a count per file, before and after (open pickers in `pk-` markup; closed fields with a number: 0), in `process/cairn/reviews/POLY-301/review.md`.
2. Each redrawn state is looked at in a browser at desktop and phone width: shots at 1280 and 390 of the 13 states, recorded on the issue.

Files: the five drawings, their thumbnails if the first state changes visibly, `docs/DESIGN/index.html` and the spec only if a state's description changes, the review folder.

Expected risk: low (design docs and tracker files).

Decisions:
- The drawings are changed by a script whose every replace is asserted (the `design` skill's Gotchas), kept in the review folder so it can be reread.
- The tree in each picker follows `account-picker.html`: five top levels, the chosen account's group open, names only, a count on a closed parent. Notes a picker carries today (inactive, kept, a reason) stay, on the rows the tree gives them.
- Counts beside closed parents illustrate; they are not read from a seeded book (as POLY-289).
- No DESIGN version bump unless the spec's screen list changes.

Estimate: 90 minutes, about $15.
