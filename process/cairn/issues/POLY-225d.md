---
id: POLY-225d
title: Header search: the design check
status: in-progress
milestone: POLY-M2d
parent: POLY-225
blocked_by: []
assignee: ux-designer
paths: [docs/DESIGN/**, process/cairn/issues/POLY-225a.md, process/cairn/reviews/POLY-225/**, process/cairn/issues/POLY-225.md]
labels: [search]
priority: P2
pr: null
created: 2026-12-16
updated: 2026-12-16
---

The built search read against the drawing, every state at 1280 and 390.

## Acceptance criteria
- [x] Every drawn state is passed on built shots of the final sha, at both widths.

## Comments

### @ux-designer — 2026-12-16

Design check passed, DESIGN 0.60.1. Every drawn state was read on the real route at 1280 and 390 with qa's fixture people (frontend-225 temp/poly-225-built/route/, 28 shots): closed, open, loading, error, no-match, results, single-entity, journal-id, long, show-all and viewer, with results-end, show-all-end and viewer-pending. The later fixes (selector labels and type words at 31a5643ec, the scope line wrapping) were read on retake/ at the tip 075a5f28d: open, results, results-end, show-all-end and viewer-pending at both widths. Both fixes change only the foot and the type words, and the retake shows them. search.spec.ts 23/23 on 075a5f28d per frontend-225. The one-seat foot reads plainly (spec @ e63f42b7c), seen on the route's single-entity shots.
