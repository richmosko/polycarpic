---
id: POLY-289
title: Chart drawings and phone number column
status: done
milestone: POLY-M2b
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/304
created: 2026-12-26
updated: 2026-12-28
---


Two items carried from POLY-263 that need the designer's eye, not a code fix alone.

The drawings `docs/DESIGN/styled-screens/chart-templates.html` and `account-move.html` still show the picker as it was before the tree (POLY-262); only `account-picker.html` shows the tree. And POLY-263 asked for one width for the chart's number column on a phone, with no record of which chart or row showed the fault: on the built screen at 390px a chart with deep numbers puts each number on its own line at one left edge, and an ordinary chart gives the number a fixed 5.5rem track. The fault has to be shown on a screen before it can be fixed.

## Acceptance criteria
- [x] The drawings `chart-templates.html` and `account-move.html` show the tree picker the app uses. — docs/DESIGN/styled-screens/chart-templates.html, account-move.html; process/cairn/reviews/POLY-289/review.md
- [x] The phone number-column fault is shown on a built screen (which chart, which rows) and fixed, or the criterion is closed as already met with the shots that show it. — closed as already met: process/cairn/reviews/POLY-289/deep-open-390.png, ordinary-open-390.png

## Comments

### @team-lead — 2026-12-28

Worked under `/work-issue`, the fourth of the four overnight loops. Branch: `feature/poly-289-chart-drawings-phone-column`. Risk: `low`.

**Decisions**
- The two drawings are redrawn by a script from their own rows, into the markup `account-picker.html` uses; the dimmed-row and why-line styles are copied from the app's `picker.css` into `screen.css`.
- Top levels and expense groups are rows that cannot be chosen in Add an account; in Move the account's own group is a place, as the old drawing had it.
- No test: a text check of a drawing proves little. The check was a browser look at five states.
- Criterion 2 is closed as already met, with two shots of the built app at 390px. It is the Principal's to reopen.
- DESIGN 0.71.0. Two spec phrases corrected (the group's own row; `pk-hit-why`).

**Left:** five other drawings still show the old picker (listed in `review.md`).

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/304. Waits for the Principal's eye (overnight run).
