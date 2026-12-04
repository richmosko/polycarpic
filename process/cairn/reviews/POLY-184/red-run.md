---
kind: record
issue: POLY-184
author: qa-engineer
---

# POLY-184 red run (batch 1)

Command: `pnpm vitest run --config tests/ci/vitest.config.ts --exclude '.claude/**'` (no container). Tree: batch 1 on top of 0e2a4600. 1280 tests, 1253 pass, 27 fail; every failure is in a file named below.

## Red on the tree today (the build makes them pass)

| item | file | red | right reason |
|---|---|---|---|
| A3 | tests/ci/pre-pr-readers.test.ts | 9 | `--readers` and the run-mode line do not exist; contract in the file header |
| A5 | tests/ci/lint-scope.test.ts | 5 | `pnpm lint` omits tests/ci and tests/db; eslint ignores both (no config) |
| A6 | tests/ci/web-build-guard.test.ts | 1 | web-server-limits.test.ts has no `beforeAll(requireBuild)` before its build-tree read |
| B1 | tests/ci/backup-job.test.ts | 8 | the backup suite and age install are still image-job steps; no `backup` job |
| B1 | tests/ci/aggregate.test.ts | 4 | `app` and REQUIRED do not read a `backup` job (a red backup suite would not block the merge) |

Job id for B1 is `backup` (contract in backup-job.test.ts header): `needs: changes`, `if:` exactly the backup key, `contents: read`, `app` needs it, REQUIRED.backup = image + backup.

## Pins that hold today, each shown red on a mutant

| item | file | mutant (inside the file, as a control) |
|---|---|---|
| A2, S7 | tests/ci/shared-script-needs.test.ts | fixture script x.sh called from two jobs, one without install-trivy: flagged; build.yml and ci.yml with the install step removed: flagged; nested call via wrap.sh found |
| A9 | tests/ci/pre-pr-log-line.test.ts | synthetic outputs with the line drifted, doubled, after the tail: flagged. Real mutant: pre-pr.mjs printing the line after the tail made the real-run test fail; reverted, tree clean |
| S15 | tests/ci/cache-refusal.test.ts | build.yml with cache-from, actions/cache, no-cache false, image.sh build, a registry cache flag, TRIVY_CACHE: each flagged |
| S16 | same | image.sh arm with cache-from flagged; stub-docker run with cache env set still builds with --no-cache --pull |
| S17 | same | a ci.yml job with a build cache and id-token flagged |

A6's second half (startWeb calls requireBuild before it spawns) holds today and has its own control.

## Not covered by a test, and why

- A1, A4: after the record format lands (devops-184, record-format.md).
- A7, A8, A10: text fixes, no test (lead). Gitleaks over the branch is the A7 check.
- A2 beyond Trivy: host node/pnpm is already walked over every workflow and script by shared-script-setup.test.ts; docker and git are on every runner; Compose has compose-pin.test.ts.
- A6 builds nothing: the test fails by name (requireBuild), as the issue allows.

## Batch 2: A4 and A1 (record-format.md @ 746b3e17 with F6 to F8)

| item | file | red now | right reason |
|---|---|---|---|
| A4 writer | tests/ci/pre-pr-record.test.ts | 13 of 20 | `--no-image` unknown; no record file; no image line; no image steps in the plan |
| A4 reader | scripts/cairn/tests/test_pre_pr_record.py | 15 of 16 | `scripts/cairn/pre_pr_record.py` does not exist |
| A4 skill | tests/workflow/test_poly184_finish_skip_text.py | 5 of 5 | skill still runs `( cd scripts/cairn && ... )`, no reader call, no skip line |

The 7 writer tests that pass today are the negative cases (no record for a failed suite, a dirty tree, `--cairn-run false|ledger`, `--workflow`/`--repo`, a stale record deleted); they pass because no record is ever written, and each has its positive twin in the red set (the clean-tree test), so a writer that always writes is caught by them. The fixture was run once against today's script with the image step off: lint, cairn and guard all green, so a green run is reachable. Fixture: ci.yml with every `run:` replaced by `true` except the suite, the secret scan (stub gitleaks at the pin, a fake merge base) and the three image steps (stub docker records cwd and arguments; stub auth-route-count prints 7; an exported EXPECTED_ROUTES=999 must never reach the check).
Contract notes for the build: reader CLI is `pre_pr_record.py check --command '<string>'`; the skill passes `python3 scripts/cairn/run_tests.py --gate finish`; the fixture's image steps are named by the real ci.yml (an unknown image step name is refused, S2); the record's `image` is `{status: 'not-run', reason}` or `ran-ok`.
