---
id: POLY-209
title: Chart templates and chooser
status: backlog
milestone: POLY-M2a
parent: null
blocked_by: [POLY-65, POLY-232]
assignee: null
labels: []
priority: P2
pr: null
created: 2026-12-09
updated: 2026-12-15
---

Split from POLY-65 (Principal's decision 7, 2026-12-10). POLY-65 built the template mechanism and the Person template (also used for Household); Trust, Business and Holding get the bare groups.

Tier: Standard (screens and template rows behind guards already built; architect as the one reviewer, ux-designer first). Confirmed by the Principal, 2026-12-15.

## Acceptance criteria

- [ ] Trust and Corporation templates exist, with their category lists approved by the Principal before the build.
- [ ] A template is chosen at entity setup, with the entity type's template preselected.
- [ ] A manager can edit a template and save an entity's chart as a template (the Principal's expectation, 2026-12-10); scope ruled with the chart-editing issue.
- [ ] The chooser and its states are designed first (ux-designer).
