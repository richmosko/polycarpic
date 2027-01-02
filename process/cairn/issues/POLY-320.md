---
id: POLY-320
title: Roster leftovers 2
status: done
milestone: POLY-S
parent: null
blocked_by: []
assignee: team-lead
labels: []
priority: null
pr: https://github.com/richmosko/polycarpic/pull/330
created: 2026-12-31
updated: 2027-01-02
---

Follow-ups grouped from POLY-319 (split from POLY-283). All are code or notes that only the roster used. Highest risk among them: high (a hook, `infra/ci/pre-pr.mjs`).

## Acceptance criteria

- [x] `scripts/cairn/pre_pr_record.py`, the record `infra/ci/pre-pr.mjs` writes for it, `tests/ci/pre-pr-record.test.ts` and the record's format note are removed together, or the record gets a caller in `work-issue`. — tests/workflow/test_poly319_roster_cleanup.py: test_the_pre_pr_record_is_gone_with_its_writer_and_its_description; the image-step cases that shared the record's test file live on in tests/ci/pre-pr-image.test.ts
- [x] `.claude/hooks/worktree_identity.py` and its test stay with the backup agent files (the Principal, 2027-01-02), and are removed with them under the criterion below; SECURITY says the identity control is in force only when a roster runs with the hook wired in settings, which it is not. — docs/SECURITY/index.html 1.87.0, the Identity paragraph, read by the security reviewer against the tree; tests/workflow/test_poly319_roster_cleanup.py still holds the hook unwired
- [ ] When the backup agent files under `.claude/agents/` are removed (the Principal's word), the archive at `~/.claude/projects/-Users-mosko-Projects-polycarpic/memory-archive-2026-12-31/` is deleted on the Principal's word, and `retired-roles.txt` lists each removed role. — deferred to POLY-322
- [x] Whether a reviewer needs a shutdown request with team mode off is read from the agent list after the first review, and the `work-issue` gotcha is kept or reworded. — read on 2027-01-02: each of five reviewers stayed alive after its last read until a shutdown request; the gotcha is kept as written (.claude/skills/work-issue/SKILL.md)
- [ ] `process/STATE.md`'s Current Phase block no longer names a driver agent (a doc update: the merge gate refuses a STATE change outside the Active Feature block on an issue's pull request). From POLY-319. — deferred to POLY-322
- [x] The receiver test files that derive the real metrics folder from `TESTS_DIR` (`test_otel_receiver.py`, `test_otel_receiver_watchdog_attribution.py` and their siblings) use `helpers.real_metrics_dir()`, and that helper finds the main checkout from a linked worktree with `CLAUDE_PROJECT_DIR` unset. From POLY-317's review. — scripts/cairn/tests/test_worktree_metrics_path_resolution.py: MetricsPathResolutionFromALinkedWorktreeTests, NoTestFileDerivesTheRealFolderItselfTests
- [x] The testing skill's line on `must` and the comment in `tests/db/helpers/sql.ts` both say what a failed statement in the `BEGIN; SET LOCAL ROLE r; ...; COMMIT;` form leaves (the shared session in an aborted transaction until a ROLLBACK), or neither names that form. From POLY-309's review. — .claude/skills/testing/SKILL.md and tests/db/helpers/sql.ts carry the same sentence; measured on a throwaway Postgres 17 container (25P02 until ROLLBACK)

## Comments

### @team-lead — 2027-01-01

Plan. The Principal's word to start: "Start Poly 320", 2027-01-02.

Premises checked against the tree:
- Pre-PR record: nothing reads it (the finish-feature skill is gone); `infra/ci/pre-pr.mjs` still writes it, and INFRA still describes it. Remove `scripts/cairn/pre_pr_record.py`, `scripts/cairn/tests/test_pre_pr_record.py`, `tests/ci/pre-pr-record.test.ts`, the writer in `pre-pr.mjs`, and the INFRA sentence (minor version bump). The format note in `reviews/POLY-184/` is that issue's record and stays.
- Real metrics folder: eight receiver test files derive it from `TESTS_DIR`, not four. All use `helpers.real_metrics_dir()`, and the helper finds the main checkout from a linked worktree with `CLAUDE_PROJECT_DIR` unset. Test: in `test_worktree_metrics_path_resolution.py`.
- The `must` form: the skill line and the helper comment both say what a failed statement leaves.
- Reviewer shutdown: five reviewers on 2027-01-02 each stayed alive until a shutdown request and ended on it. The gotcha is kept.
- Two lessons: a fixture with typed dates (testing skill, one line); the CI watch started before the checks are listed, a second time, becomes a script in `work-issue/scripts/` that the skill names in place of the hand-typed watch.

Not in this pull request:
- The STATE driver-agent line: a doc update of its own (the merge gate refuses it here).
- The backup agent files and the memory archive: the Principal's word, not asked now; the criterion stays open.
- `.claude/hooks/worktree_identity.py`: SECURITY names it as a control. Asked of the Principal before anything is removed.

Expected risk: high (`infra/ci`, `.claude/skills`, cairn tests). `pnpm pre-pr` cannot exit 0 on this Mac for a change under `infra/ci` (the documented two steps).
Estimate: 90 minutes, about $20.

### @team-lead — 2027-01-01

The Principal's decision, 2027-01-02, on `.claude/hooks/worktree_identity.py`: "A". Option A as asked: keep the hook with the backup agent files, and correct SECURITY now, which describes it in the present tense as a working control while it has not been wired in settings since team mode went off. The hook and its test go when the agent files go. The criterion is amended in place.

### @team-lead — 2027-01-01

PR opened: https://github.com/richmosko/polycarpic/pull/330. Closes when it merges. Two criteria are deferred to POLY-322. POLY-320 is the last open issue of POLY-S, so the milestone is set done in the same commit.

### @team-lead — 2027-01-02

The Principal, 2027-01-02, on the security reviewer's point that no accepted-risk row records that `guard-push` judges no commit in the single-session loop: "accept risk". Recorded as R-48 in SECURITY 1.88.0.
