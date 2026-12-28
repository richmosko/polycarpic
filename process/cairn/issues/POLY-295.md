---
id: POLY-295
title: DB gate: run shows its base
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/301
created: 2026-12-26
updated: 2026-12-28
---

Kept limit of POLY-292 (`process/cairn/reviews/POLY-292/review.md`). `db_gate.py` passes when every `db` shard is green in the newest CI run on the pushed head. A run started by hand on that head with a late `base` input can select one database area and run fewer files, and still show three green shards: the run does not show which base it used, so the script cannot tell.

**Effort:** S.

## Acceptance criteria
- [x] A dispatched `ci.yml` run shows its base where `gh` can read it (the run name, or an output of the `changes` job). — tests/workflow/test_poly292_db_gate.py: test_ci_names_a_dispatched_run_for_its_base; run 52257249155 shows it
- [x] `db_gate.py` refuses a run whose base is not the branch's merge base with `origin/main`, with a test and a planted fault. — tests/workflow/test_poly292_db_gate.py: test_a_dispatched_run_from_another_base_refuses_and_names_both; process/cairn/reviews/POLY-295/plants.json
- [x] `risk.py` calls the `ci.yml` change high (box); the Principal's merge word. — `risk.py` on the branch: `high box .github/workflows/ci.yml`; merged on the Principal's word

## Comments

### @team-lead — 2026-12-28

Started under `/work-issue`, the first of four overnight loops the Principal granted on 2026-12-28 (295, 282 first slice with housekeeping, 245, 289); each stops at a reviewed, green pull request for their word. Branch: `feature/poly-295-db-gate-run-base`.

**Premise checked.** `ci.yml` has no `run-name`; `db_gate.py` reads `databaseId,status,headSha,createdAt` and its own comment says nothing in a run shows its base.

**Criteria and proof**
- A dispatched run shows its base where `gh` can read it — `ci.yml` gets `run-name`: `ci (base <sha>)` or `ci (base full)` for a dispatch, the default name otherwise. A text test pins the line; one real dispatch on this branch shows the name `gh` returns.
- `db_gate.py` refuses a run whose base is not the branch's merge base — tests in `tests/workflow/test_poly292_db_gate.py` (the gate's own file) for: the right base passes, a full run passes, another base refuses and names both, a name with no base refuses, an unknown event refuses, `--dispatch` replaces a wrong-base run once. One plant per branch.
- `risk.py` calls the change high — read from the script at step 4.

**Files:** `.github/workflows/ci.yml`, `.claude/skills/work-issue/scripts/db_gate.py`, `tests/workflow/test_poly292_db_gate.py`.

**Expected risk:** `high` (box, gate).

**Decisions**
- The run name, not a job output: `gh run list` returns it with no extra call per run.
- A pull-request run is accepted as before: GitHub fixes its base, and that base is `main`'s tip, which selects no fewer files than the merge base.
- A full dispatched run (no base) is accepted: it runs every database file.
- A run of any other event, or with a field missing, is refused: refuse by default.
- Kept limit: a branch that edits `run-name` in its own `ci.yml` could show a base it did not use. That edit is a `ci.yml` change, which `risk.py` calls high.

**Estimate:** 45 minutes, $10.

### @team-lead — 2026-12-28

PR opened: https://github.com/richmosko/polycarpic/pull/301. Waits for the Principal's word (overnight run).

Capture: a push chained after `pnpm pre-pr` with `;` goes out on a red check. Chain with `&&`, or read the exit first. On this Mac pre-pr cannot exit 0 for a `.github/` change (Compose pin, local shellcheck): read that only those two steps failed before pushing.
