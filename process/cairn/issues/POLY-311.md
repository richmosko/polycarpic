---
id: POLY-311
title: Architecture skill: migrations and database design
status: in-progress
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: null
created: 2026-12-29
updated: 2026-12-29
---

Fourth slice of POLY-282 (domain skills, written as gaps show). The roster's architect ruled every migration before it was built; in the one-session loop nobody does. POLY-303 and POLY-305 each added a migration with no design-time rules loaded: the only migration text a session reads today is the reviewer's checklist (`.claude/skills/risk-review/references/migrations.md`), which is read after the build. This slice writes the author's side as the `architecture` skill, from failures the tracker's review records hold, and maps it to the migration paths so the edit guard asks for it.

POLY-282 stays open: the skill counts as done there once a migration issue has been worked with it loaded. `scope-check` is not in this slice: it reads release sections of the V1 major that do not exist yet.

## Acceptance criteria

- [ ] `.claude/skills/architecture/SKILL.md` has a trigger description and a Gotchas section, and every rule cites an issue whose tracker record holds the failure.
- [ ] Every file the skill names exists, and the test fails when one is renamed.
- [ ] The edit guard asks for `architecture` on a migration, on `packages/db/sql/` and on `layers.json`, shown red by a planted fault.
- [ ] The skill repeats no question of the reviewer's migration checklist: it points to it.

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
