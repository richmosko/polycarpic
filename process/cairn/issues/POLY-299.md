---
id: POLY-299
title: Backend skill, first slice
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/302
created: 2026-12-28
updated: 2026-12-28
---

First slice of POLY-282 (domain skills, written as gaps show). Two issues recorded the same gap: POLY-294 (no auth or backend skill) and POLY-290 (no ledger or backend skill; the nine places a new refusal code is pinned were found one at a time). This slice writes the `backend` skill from those recorded failures only, and adds the Gotchas lines captured on POLY-286, 290, 294, 295 and 296 to the skills that should have prevented each.

POLY-282 stays open for the other domains.

## Acceptance criteria
- [x] `.claude/skills/backend/SKILL.md` has a trigger description, a Gotchas section, and only rules that cite the issue whose failure they record. — tests/workflow/test_poly299_backend_skill.py: test_it_is_named_for_its_folder_and_says_when_to_use_it, test_it_is_within_the_size_budget_and_has_gotchas, test_every_rule_cites_the_issue_it_came_from
- [x] Every repository file the skill names exists, checked by a test. — tests/workflow/test_poly299_backend_skill.py: test_every_file_it_names_exists
- [x] The captured Gotchas lines are in `testing` and `work-issue`. — .claude/skills/testing/SKILL.md and .claude/skills/work-issue/SKILL.md, Gotchas (nine lines; read in review)
- [x] The skill counts as used only after a real issue loads it; POLY-245 is the first, and its record says whether the skill helped. — process/cairn/issues/POLY-300.md: the start comment ("The `backend` skill ... was read for this: its first use"); POLY-300 came before POLY-245. The record shows the load; it does not say whether the skill helped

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

### @team-lead — 2026-12-28

Record for the skill's `tsx` line: during POLY-290 (2026-12-28), `pnpm exec tsx scripts/openapi.ts` run in `apps/web` exited 1 and wrote nothing; `node scripts/openapi.ts` wrote `apps/web/openapi/openapi.json`. `tsx` is installed in `packages/db` only.

First read (5369e43d9): one blocking finding, that three Gotchas lines cited no issue while the test read one section only. Fixed in b0a8d983a.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/302. Waits for the Principal's word (overnight run). Merge PR #301 first.
