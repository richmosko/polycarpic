---
id: POLY-178
title: Shell: polish and cleanup
status: in-progress
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
labels: [polish, frontend]
priority: P3
pr: null
created: 2026-12-01
updated: 2026-12-01
---

One batch of small items left by POLY-133 (PR #178), none of them a fault in what shipped. Sources: `process/cairn/reviews/POLY-133/design-review.md` (the designer's follow-up rows and re-check), `verdict.md` (follow-ups), and the lead's browser walk. New pages and states go to the ux-designer before any build.

## Acceptance criteria

- [ ] In dark mode the current nav item's label uses the drawn colour (it reads near-black today; predates POLY-133).
- [ ] The account avatar circle in the sidebar and the phone sheet uses the drawn fill (grey today; predates POLY-133).
- [ ] The desktop account menu matches the drawing: "Keyboard shortcuts" with its icon, and Theme as one row.
- [ ] The wide-screen "more" control follows DESIGN's rule once a page has actions, or DESIGN is changed to say it shows only when a page has any (left unbuilt in POLY-133, ruling Addendum 3).
- [ ] The not-found page inside the shell is designed and built; today it is a bare "404 Not Found" under the top row.
- [ ] A built screenshot exists for the "no entity" state (or, if no fixture can reach it, it rests on `entity-selector.ssr.test.ts`). The drill-down back link and the open "More actions" menu are shot by the first issue that builds a page with one.

## Comments

### @team-lead — 2026-12-01

Started 2026-12-02 inside POLY-177's loop (branch `feature/poly-177-offers-and-shell-polish`, one PR for both); the stages are POLY-177's sub-issues and the records are under `process/cairn/reviews/POLY-177/`.
