---
id: POLY-315
title: Infra skill, with the restore-log pin
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: [workflow]
priority: P2
pr: https://github.com/richmosko/polycarpic/pull/318
created: 2026-12-30
updated: 2026-12-30
---

Part of POLY-282, which names a deploy skill and found nothing covering `infra/`. One `infra` skill holds the author's side of a change to the box, the deploy, the backup scripts, the images and the CI workflows. The reviewer's questions stay in `.claude/skills/risk-review/references/box.md` and what is read after a merge stays in `verify`; neither is repeated.

Its first use is in this issue: the test POLY-245 asks for (POLY-190 advice A7), which pins the scratch server's log print in `infra/backup/restore-lib.sh` to `scratch_wait`. Printed after a data load, an ERROR line could carry a row value.

## Acceptance criteria
- [x] `.claude/skills/infra/SKILL.md` exists with a trigger description, a Gotchas section, at most 80 lines, and only rules with a recorded failure behind them (each cites an issue whose record holds it). — tests/workflow/test_poly315_infra_skill.py: test_it_is_named_for_its_folder_and_says_when_to_use_it, test_it_is_short_and_has_gotchas, test_every_rule_cites_an_issue_that_is_in_the_tracker; the records were read by hand (review.md)
- [x] It points to the reviewer's checklist and to `verify`, and every file it names exists. — tests/workflow/test_poly315_infra_skill.py: test_it_points_to_the_checklist_and_to_verify_and_every_named_file_exists
- [x] The edit guard's path map asks for the skill on `infra/`, the workflows and the Dockerfiles, with a test. — tests/workflow/test_skill_hooks.py: test_the_box_the_workflows_and_the_images_need_infra; tests/workflow/test_poly315_infra_skill.py: test_every_path_the_guard_maps_to_it_matches_a_file
- [x] A test fails when the scratch server's log is read anywhere but `scratch_wait`, when `scratch_wait` is called anywhere but straight after the server starts, and when a DETAIL, STATEMENT, CONTEXT or HINT line or a non-printable byte gets through its print. — tests/infra/restore-log-print.test.ts: the three describe blocks, 10 cases
- [x] POLY-245's item is marked done there, and POLY-282 records what is left. — process/cairn/issues/POLY-245.md: the item and the new one below it; process/cairn/issues/POLY-282.md: team-lead comment of 2026-12-31

## Comments

### @team-lead — 2026-12-30

Plan. Skills loaded: work-issue, testing.

Premise checked against the tree: no skill maps `infra/`, `.github/workflows/` or a Dockerfile in `.claude/hooks/skill_paths.json`; `/tmp/postgres.log` is written in `scratch_postgres` and read only in `scratch_wait` (`infra/backup/restore-lib.sh:221,230`), which both restore paths call on the line after the server starts; no test names `scratch_wait` or the log.

Criteria and proof:
1, 2. `tests/workflow/test_poly315_infra_skill.py`, on the pattern of POLY-314's: name, "Use when", Gotchas, 80 lines, every rule line cites an issue in the tracker, named files exist, the checklist and `verify` are named. Each citation is checked by hand against the record; a lesson whose record does not hold the failure is left out and listed in the review record.
3. Guard map: `infra/**`, `.github/workflows/**`, `Dockerfile`; a case in `tests/workflow/test_skill_hooks.py`.
4. `tests/infra/restore-log-print.test.ts`, no container (the lint job, runs on this Mac): the log path occurs twice in `infra/` shell files, the read inside `scratch_wait`; every call of `scratch_wait` follows `scratch_postgres` on the line before; and `scratch_wait` run with a fake `docker` that never becomes ready and a planted log prints no DETAIL, STATEMENT, CONTEXT or HINT line, no byte outside printable ASCII, and at most 20 lines. Planted faults for each.
5. POLY-245's item struck with a comment; a comment on POLY-282.

Expected risk: high (gate: `.claude/`, `tests/workflow/`). `restore-lib.sh` is not changed. One reviewer on Fable, then the Principal's word.

Decisions:
- One skill named `infra`, not `deploy` and `infra` apart: the same files and the same reviewer checklist cover both.
- `infra/ci/changes.mjs` stays inside the map, so a new database test's `DB_AREAS` line needs the skill: that file is where a test drops out of every CI list.
- The restore-log test is static and scripted, not a container test: the rule is about where the print is called, and a container run would be CI-only.

Estimate: 90 minutes, about $25.

### @team-lead — 2026-12-30

PR opened: https://github.com/richmosko/polycarpic/pull/318. Closes when it merges.
