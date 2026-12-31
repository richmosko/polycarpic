---
id: POLY-301
title: Five drawings show the old picker
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/320
created: 2026-12-28
updated: 2026-12-31
---


POLY-289 redrew `chart-templates.html` and `account-move.html` to the tree picker the app builds (`apps/web/src/lib/accounts/CategoryPicker.svelte`). Five other drawings under `docs/DESIGN/styled-screens/` still show the earlier flat picker: `contra-accounts.html`, `correct-imported.html`, `custodial-feeds.html`, `journal-entry.html`, `linked-entries.html`.

## Acceptance criteria

- [x] Each of the five drawings shows the tree picker in every state that opens an account picker, with closed fields showing the name without the number. — process/cairn/reviews/POLY-301/redraw.py: its asserted counts (13 open pickers, 183 closed fields, no earlier picker markup left), in review.md, Criterion 1
- [x] Each redrawn state is looked at in a browser at desktop and phone width, and the looks are recorded on the issue. — process/cairn/reviews/POLY-301/review.md: the table of 13 states at 1280 and 390, with three findings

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

### @team-lead — 2026-12-31

Looked at in a browser, 2026-12-31: all 13 redrawn states at 1280 and at 390 wide (table in `process/cairn/reviews/POLY-301/review.md`). 25 of 26 matched at first look. One must-fix, fixed here: at 390 the Adjust balance picker was a sliver about 30 px wide, a fault the earlier drawing already had. Two findings are about the app, not the drawings, and are left for a follow-up: at 390 a long path cuts off the tax treatment of a found category; and the Adjust balance foot says "3200 Reconciliation adjustments first", which is true only of a search.

The closed-field count is 183, not the 193 of the plan: ten were numbers on posted entry lines, which are not picker fields.

Gaps for the capture step, to land with POLY-282 (a skill edit would make this change high risk): the 390 capture recipe in the `design` skill is marked not run and works, with two additions; a STATE replace that ran to the end of the file was made again here and caught by reading the diff (the merge gate also refuses it).

### @team-lead — 2026-12-31

PR opened: https://github.com/richmosko/polycarpic/pull/320. Closes when it merges.
