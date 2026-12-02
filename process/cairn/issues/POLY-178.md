---
id: POLY-178
title: Shell: polish and cleanup
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: frontend-lead
labels: [polish, frontend]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/182
created: 2026-12-01
updated: 2026-12-01
---

One batch of small items left by POLY-133 (PR #178), none of them a fault in what shipped. Sources: `process/cairn/reviews/POLY-133/design-review.md` (the designer's follow-up rows and re-check), `verdict.md` (follow-ups), and the lead's browser walk. New pages and states go to the ux-designer before any build.

## Acceptance criteria

- [x] In dark mode the current nav item's label uses the drawn colour (it reads near-black today; predates POLY-133). — apps/web/tests/e2e/shell.spec.ts: "the current nav item's label is --sidebar-accent-foreground" (light and dark)
- [x] The account avatar circle in the sidebar and the phone sheet uses the drawn fill (grey today; predates POLY-133). — apps/web/tests/e2e/shell.spec.ts: "the avatar circle is filled --secondary…"; shell-phone.spec.ts: "the sheet's avatar circle…"
- [x] The desktop account menu matches the drawing: "Keyboard shortcuts" with its icon, and Theme as one row. — apps/web/tests/e2e/shell.spec.ts: "the desktop account menu, as drawn" (icon, one row, one top, keyboard)
- [x] The wide-screen "more" control follows DESIGN's rule once a page has actions, or DESIGN is changed to say it shows only when a page has any (left unbuilt in POLY-133, ruling Addendum 3). — apps/web/tests/e2e/shell.spec.ts: "1280: no More actions control…" (rule: shown only when a page has actions; nothing built)
- [x] The not-found page inside the shell is designed and built; today it is a bare "404 Not Found" under the top row. — apps/web/src/routes/error-page.test.ts, apps/web/src/error-html.test.ts, shell.spec.ts "a signed-in 404"
- [x] A built screenshot exists for the "no entity" state (or, if no fixture can reach it, it rests on `entity-selector.ssr.test.ts`). The drill-down back link and the open "More actions" menu are shot by the first issue that builds a page with one. — shots in temp/poly-177-built/ (no entity; drill-down back link and open More actions menu moved to the first issue that builds one, per the lead's decision on POLY-177); ux-177's re-check at 7c61b7b5 in design-review.md

## Comments

### @team-lead — 2026-12-01

Started 2026-12-02 inside POLY-177's loop (branch `feature/poly-177-offers-and-shell-polish`, one PR for both); the stages are POLY-177's sub-issues and the records are under `process/cairn/reviews/POLY-177/`.

### @team-lead — 2026-12-01

Closed with POLY-177 via PR #182; records under process/cairn/reviews/POLY-177/.
