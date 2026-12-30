---
id: POLY-311
title: Architecture skill: migrations and database design
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/315
created: 2026-12-29
updated: 2026-12-29
---

Fourth slice of POLY-282 (domain skills, written as gaps show). The roster's architect ruled every migration before it was built; in the one-session loop nobody does. POLY-303 and POLY-305 each added a migration with no design-time rules loaded: the only migration text a session reads today is the reviewer's checklist (`.claude/skills/risk-review/references/migrations.md`), which is read after the build. This slice writes the author's side as the `architecture` skill, from failures the tracker's review records hold, and maps it to the migration paths so the edit guard asks for it.

POLY-282 stays open: the skill counts as done there once a migration issue has been worked with it loaded. `scope-check` is not in this slice: it reads release sections of the V1 major that do not exist yet.

## Acceptance criteria

- [x] `.claude/skills/architecture/SKILL.md` has a trigger description and a Gotchas section, and every rule cites an issue whose tracker record holds the failure. — tests/workflow/test_poly311_architecture_skill.py: test_it_is_named_for_its_folder_and_says_when_to_use_it, test_it_is_short_and_has_gotchas, test_every_rule_cites_an_issue_that_is_in_the_tracker; that each record holds its failure: the reviewer's read of all 14 citations (process/cairn/reviews/POLY-311/review.md)
- [x] Every file the skill names exists, and the test fails when one is renamed. — tests/workflow/test_poly311_architecture_skill.py: test_every_file_it_names_exists; plants "a named file is renamed in the skill", "a root file is renamed in the skill"
- [x] The edit guard asks for `architecture` on a migration, on `packages/db/sql/` and on `layers.json`, shown red by a planted fault. — tests/workflow/test_skill_hooks.py: test_a_migration_the_role_file_and_the_layer_map_need_architecture; tests/workflow/test_poly311_architecture_skill.py: test_every_path_the_guard_maps_to_it_exists; process/cairn/reviews/POLY-311/plants.json, 14 of 14 caught
- [x] The skill repeats no question of the reviewer's migration checklist: it points to it. — tests/workflow/test_poly311_architecture_skill.py: test_it_points_to_the_reviewers_checklist; the overlap was the reviewer's note and was reworded (review.md)

## Comments

### @team-lead — 2026-12-29

Plan (work-issue, one session). Expected risk: `high` (gate: `.claude/`); one general reviewer on Fable, then the Principal's word. No security reviewer: no auth, tenancy, ledger, migration, secrets or import path changes, only text about them.

**Criteria and proof**
1. Trigger description, Gotchas, every rule cites a held failure: `tests/workflow/test_poly311_architecture_skill.py` checks the frontmatter, the section, that each rule line names an issue and that each issue is in the tracker. That a record holds the failure cannot be tested: the reviewer checks each citation against the record (the first read of POLY-307 found five that did not hold).
2. Every named file exists: the same test file.
3. The guard asks for `architecture`: `tests/workflow/test_skill_hooks.py`, one case per mapped path, with a planted fault per glob in `process/cairn/reviews/POLY-311/plants.json`.
4. No repeated reviewer question: read by the reviewer.

**Files:** `.claude/skills/architecture/SKILL.md`, `.claude/hooks/skill_paths.json`, the two test files, `.claude/skills/work-issue/SKILL.md` only if step 3 needs the name.

**Decisions**
- Source: the architect's lessons that concern migrations, grants, definers, constraints and reads under row-level security, each checked against `process/cairn/reviews/<ID>/`. A lesson about how a ruling was written or messaged is left out: there is no ruling in this loop.
- A migration path needs `backend` and `architecture` both (the guard asks for every match). Default kept: `packages/**` stays with `backend`.
- The layer map and "when a decision goes in DECISIONS" get a line only if a record holds a failure; otherwise they are left out and the gap is noted here.
- Parser and lexer lessons (POLY-131, POLY-134) wait for POLY-284: they belong in `risk-review` or `backend`.
- Real use is not a criterion here; it is POLY-282's. The next migration issue is the use.

**Estimate:** 60 minutes, $15.

### @team-lead — 2026-12-29

PR opened: https://github.com/richmosko/polycarpic/pull/315. Closes when it merges. Review: one blocking finding, fixed; second read clean at 5a0eb67f6 (`process/cairn/reviews/POLY-311/review.md`).

Capture (step 8):
- The neighbouring-guard gotcha in `testing` was missed a third time (the migration case expected `backend` while `architecture` was also missing). The plant run caught it, as it did in POLY-310: the plant run is the check, so no new script.
- The named-file test copied from POLY-307 could not see a file at the repository root. Fixed here; the POLY-307 test has the same regex and names no root file today.
- Gap, as on POLY-310: no skill or map entry for `infra/` (`infra/postgres/gate-check.sql`, `infra/backup/always-triggers.txt`).
- `scope-check` cannot be written yet: the V1 major holds no release sections. Put to the Principal.
