---
id: POLY-299
title: Backend skill, first slice
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-28
updated: 2026-12-28
---

First slice of POLY-282 (domain skills, written as gaps show). Two issues recorded the same gap: POLY-294 (no auth or backend skill) and POLY-290 (no ledger or backend skill; the nine places a new refusal code is pinned were found one at a time). This slice writes the `backend` skill from those recorded failures only, and adds the Gotchas lines captured on POLY-286, 290, 294, 295 and 296 to the skills that should have prevented each.

POLY-282 stays open for the other domains.

## Acceptance criteria
- [ ] `.claude/skills/backend/SKILL.md` has a trigger description, a Gotchas section, and only rules that cite the issue whose failure they record.
- [ ] Every repository file the skill names exists, checked by a test.
- [ ] The captured Gotchas lines are in `testing` and `work-issue`.
- [ ] The skill counts as used only after a real issue loads it; POLY-245 is the first, and its record says whether the skill helped. — deferred to POLY-245

## Comments

### @team-lead — 2026-12-28

Started under `/work-issue`, the second of the four overnight loops. Branch: `feature/poly-299-backend-skill-first-slice`.

**Files:** `.claude/skills/backend/SKILL.md` (new), `.claude/skills/testing/SKILL.md` and `.claude/skills/work-issue/SKILL.md` (Gotchas lines), `tests/workflow/test_poly299_backend_skill.py` (new). Also filed here: POLY-297 (receiver status) and POLY-298 (staging poll handed an old build).

**Expected risk:** `high` (gate: `.claude/` and `tests/workflow/`).

**Decisions**
- A plain issue, not a sub-issue of POLY-282: `cairn new --parent` gave the id `POLY-282a`, which the merge gate cannot read from a branch name.
- The skill holds only what an issue recorded; the agent file's general advice is not copied.
- The tests were written with the text, not before it: the text is the change.
- Criterion 4 cannot be met in this pull request; it is deferred to POLY-245.

**Estimate:** 30 minutes, $8.
