---
kind: record
issue: POLY-184
author: qa-engineer
---

# POLY-184 gate at c90c0b27

## Runs (this Mac, worktree qa-184, clean tree)

| run | result |
|---|---|
| `tests/ci` (53 files, `--exclude '.claude/**'`) | 1312 / 1312 pass, 94 s |
| `tests/infra` default config (wiring pins, lint fixtures) | 731 pass, 3 skipped, 24 s |
| cairn Python suite `run_tests.py --gate finish` (2265 tests, includes `tests/workflow` and the reader tests) | OK, 4 skipped (named, unrelated) |
| cairn JS suite (`node --test`) | 494 / 494 |
| `pnpm pre-pr` end to end, image on (container step; "starting" and "clear" sent) | 1 step failed: "The running Compose is the pinned one": this Mac has Compose 5.8.1, the pin is 5.7.1 (environment, the operator-install step; same as the record-format's own example). Every other step ok, image built (43 s) and `image.sh check` ok (10 s), route count from the checkout. 70 reader tests selected, 40 under tests/ci covered by the CI-suite step, not run twice, the others named as not run here. The record was written. |
| `pre_pr_record.py check` after the run | honoured: "cairn suite ran-ok on c90c0b273feb" (exit 0) |
| refusal: a commit after the record | checked after this file's commit, below |
| gitleaks 8.30.1 over `origin/main..HEAD` | 28 commits, no leaks (A7) |

## Criteria (all proven on the tree)

| item | proof |
|---|---|
| A1 | tests/ci/pre-pr-record.test.ts (image steps, S1 S2 S3 S5 S6, F9 trigger from the image job's `if:`); the real run above built and checked the image and printed the not-run list |
| A2 | tests/ci/shared-script-needs.test.ts (S7: discovery from every workflow; Trivy install order; mutants on build.yml and ci.yml) with shared-script-setup.test.ts |
| A3 | tests/ci/pre-pr-readers.test.ts, pre-pr-readers-covered.test.ts (S9, S10); real run selected 70 |
| A4 | tests/ci/pre-pr-record.test.ts (writer: S11 S13 F6 F7), scripts/cairn/tests/test_pre_pr_record.py (reader: S12), tests/workflow/test_poly184_finish_skip_text.py (S14, F8) |
| A5 | tests/ci/lint-scope.test.ts; `eslint` passed in the real run |
| A6 | tests/ci/web-build-guard.test.ts |
| A7 | build-review.md line 157 describes the dummy in words; gitleaks clean, no ignore entry added |
| A8 | slot-waits.mjs line 2 shows the three arguments (read) |
| A9 | tests/ci/pre-pr-log-line.test.ts (shown red on a real mutant) |
| A10 | WORKFLOW.md line 110: a second dispatch on the same branch cancels the first (read) |
| B2 | decision recorded: issue comment of 2026-12-03 (lead decisions) and inventory.md B2 |
| B3 | refused: same comment, inventory.md B3; pinned by tests/ci/cache-refusal.test.ts (S15, S16, S17, mutants) |
| B4 | explain and leave: same comment, inventory.md B4 |
| B1 | tests/ci/backup-job.test.ts and aggregate.test.ts pass (F1 F2 F3 S17 S20 S23). CI job times (from the lead): image job 867 s before (run 47200667417, backup key on; 460 to 483 s without it) and 418 s after (run 47246004883 at c90c0b27), with the new backup job 435 s in parallel, both green. The wall time of a backup-key run falls by about 430 s; no check was dropped or made conditional (S20 pinned) |

## Security conditions with tests

S1 to S3, S5, S6 (pre-pr-record), S7 (shared-script-needs), S9, S10 (pre-pr-readers), S11 to S14 (writer, reader, skill text), S15 to S17 (cache-refusal), S20, S23 and F1 to F3 (backup-job, aggregate), F6 F7 F9 (pre-pr-record), F8 (skill text). S4 holds by absence (no Trivy locally; named in `not_run`); S18, S19, S21, S22, S24 concern changes not made (no cache, no window override, no deploy-real split, B4 unchanged) and need no test. All pass.

## Notes

- The Compose-pin failure above is the only red step; it is the local Compose version and not a change of this loop. CI installs the pin.
- tests/db was not run (no database suite touches this loop's files except web-server-limits, which is pinned by source in web-build-guard.test.ts).

## Re-gate at 3e2bb7f1 (after F13, bf7cadb7, and the no-docker test fix)

- `tests/ci`: 54 files, 1317 / 1317 pass. `tests/infra`: 731 pass, 3 skipped. Both on this Mac.
- A3 against F13: tests/ci/pre-pr-readers-lint-covered.test.ts (a reader is subtracted only when its covering step is planned as run; left to CI says `backup job`) passes together with pre-pr-readers.test.ts and pre-pr-readers-covered.test.ts. The A3 tick stands.
- The no-docker test of pre-pr-record.test.ts now builds a PATH of linked tools without docker. **The Linux proof of that test is CI's** (run 47248115168 over c90c0b27..3e2bb7f1); it was not and cannot be run here.
- Not re-run, as the lead said: the cairn suites, `pnpm pre-pr` with the image, gitleaks.
