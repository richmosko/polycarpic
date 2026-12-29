---
id: POLY-308
title: Skill badge rule; POLY-305 gotchas
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/313
created: 2026-12-29
updated: 2026-12-29
---

Parent: POLY-282 (skills flow). The Principal asked (2026-12-29): "Whenever you invoke a skill, start your first response with `[Active Skill: <skill-name>]`." Add that line to CLAUDE.md, and record the three rules POLY-305 found the hard way in the skills that should have prevented them.

## Acceptance criteria

- [x] CLAUDE.md states the badge rule in the Principal's wording. — CLAUDE.md: Working principles, "Skill badge"
- [x] The testing skill's Gotchas say a full local tests/db run is done in batches, and that a test changing role on the shared connection ends the role in the same test (a finally, or SET LOCAL ROLE inside a transaction for writes). — .claude/skills/testing/SKILL.md: Gotchas, the two lines marked (POLY-305)
- [x] The risk-review skill's Gotchas say a new control or risk id is checked free before use. — .claude/skills/risk-review/SKILL.md: Gotchas, last line

## Comments

### @team-lead — 2026-12-29

PR opened: https://github.com/richmosko/polycarpic/pull/313. Closes when it merges. Review: one blocking finding (role gotcha wrong for reads), fixed in 3786a3dfa and reread; the second criterion was reworded to fit the fix. Follow-up POLY-309.
