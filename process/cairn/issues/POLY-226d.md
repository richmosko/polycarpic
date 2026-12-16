---
id: POLY-226d
title: Dashboard rows: the design check
status: done
milestone: POLY-M2d
parent: POLY-226
blocked_by: []
assignee: ux-designer
paths: [docs/DESIGN/**, process/cairn/issues/POLY-225a.md, process/cairn/reviews/POLY-226/**, process/cairn/reviews/POLY-225/**]
labels: [dashboard]
priority: P3
pr: null
created: 2026-12-16
updated: 2026-12-16
---

The built rows read against the drawing, every state at 1280 and 390, and any DESIGN text the build shows to be wrong.

## Acceptance criteria
- [x] Every drawn state is passed on built shots of the final sha, at both widths. ux-designer passed 12 shots @ 952880fcc; the final sha 30fdfc756 adds only the name title. The two empty-dashboard states were not shot: this build does not touch them.