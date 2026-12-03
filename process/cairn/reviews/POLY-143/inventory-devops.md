---
kind: finding
issue: POLY-143
author: devops-engineer
---

# POLY-143 inventory: devops items (read-only, tree at 68da1558)

**Summary**
1. 34 items: OPEN 25, PARTLY FIXED 3, FIXED 2, CHANGED 1, CANNOT TELL 3.
2. Size: S 17, M 12, L 5 (roughly 2.5 to 3.5 days of work if all taken).
3. Do first: D2 (clock starts after checkout; the `ci:db` timing record is wrong), D3 (dispatch with `base` still pays the full cairn suite), D8/D9 (hand-pinned route count + dev tools on `latest`; each cost CI runs in three loops).
4. Rulings needed: D12 (e2e cap/shard rebalance), D15 (cost attribution by session branch), D27 (loop caps). The rest are devops-only.
5. Not run: no CI runs dispatched, no suite run, no browser, no container. Status comes from reading the tree and `gh run view` on run 47147344954 only.

Notes on method: "FIXED" means the cause is gone in the tree by reading, not proven by a run.

| id | item (source) | status | evidence | size | files a fix touches | ruling? |
|---|---|---|---|---|---|---|
| D1 | `cairn` job runs the full cairn suite on a dispatch with `base` (AC3) | OPEN | ci.yml 53-56: `workflow_dispatch` writes `run=true` and exits, whatever `inputs.base` holds. (The other jobs honour `base` through `TURBO_SCM_BASE`.) | S | ci.yml (cairn job's changes step), tests/ci/ci-workflow.test.ts | no |
| D2 | `ci:db` timing record clock starts after checkout (AC2) | OPEN | ci.yml 417-419, 506-508 etc.: `Start clock` is the step after Checkout in every job (about 9 s short on db). | S | ci.yml (move step first, or use job start from API), infra/ci/job-report.mjs, tests/ci/report.test.ts | no |
| D3 | db median passes 100 s: serial group on a second Postgres cluster (AC4) | CANNOT TELL | Conditional on a measurement. No main CI run is listed in the last 20 days by `gh run list --branch main` (CI runs on PRs; main runs build.yml), so I cannot read a same-day main median. SERIAL has 9 files (tests/db/vitest.config.ts:17). | L | tests/db/vitest.config.ts, global-setup.ts, ci.yml | architect (cluster layout) |
| D4 | host-psql fallback has no version check (AC5) | OPEN | tests/db/helpers/pg.ts 62-63 and 87-88 call `sh('psql', ...)` with no `--version` check; no psql>=16 test. Overlaps qa's harness; I took it because it is a tool-version item. | S | tests/db/helpers/pg.ts (+ a test) | no |
| D5 | `tests/infra/image` unreliable on macOS (AC6) | CANNOT TELL | Needs a local run (container suite; excluded). Written-down difference: not found in WORKFLOW or INFRA by grep of "Docker for Mac" in process/WORKFLOW.md (no hit). Related: 12-01 comment (4) says two postgres.test permission cases cannot pass on Docker for Mac. | M | tests/infra/image/*.test.ts or a doc line in WORKFLOW | no |
| D6 | lighter gate for UI-only loops (AC7) | OPEN | process/WORKFLOW.md has no "lighter"/"UI-only" gate (grep). Needs the dispatch minutes measured first. | M | process/WORKFLOW.md, a classifier (path rule, e.g. infra/ci/changes.mjs), tests/ci | lead (Principal asked); seceng not needed |
| D7 | two runners on the browser suite at once / one named runner per stage (AC8) | OPEN | no lock helper found in tests/db/helpers (only bootstrap-lock.ts, per-run). Overlaps qa's container-suite lock; I took the WORKFLOW half (named runner per stage). qa owns the lock file. | S (WORKFLOW) | process/WORKFLOW.md | no |
| D8 | hand-pinned auth route count in `infra/ci/image.sh` (11-20 #6, 11-30) | OPEN | infra/ci/image.sh:74 `!== 54`; no pin found in tests/ci (grep "54" with route: none). Only the CI `image` job runs it. | S | infra/ci/image.sh (derive from AUTH_ROUTES) or a tests/ci pin beside route-policy-shape | no |
| D9 | dev tools on `latest` (11-20 #5) | OPEN | package.json:16 eslint, :22 turbo, :25 vitest are `"latest"`. | S | package.json, pnpm-lock.yaml, tests/ci/pins.test.ts (add a pin check) | no |
| D10 | `check_dist_freshness.py` blind to a single-file output (11-30 POLY-129) | OPEN | check_dist_freshness.py 331: `files()` returns empty set for a non-dir; 441/451 call `.is_dir()` on the output root. | S | scripts/cairn/check_dist_freshness.py + test | no |
| D11 | bidi guard reads UTF-16 as UTF-8 (12-01 POLY-134 F3) | OPEN | infra/ci/check-bidi.mjs line `buf.toString('utf8')`; no BOM handling (grep: none). | S | infra/ci/check-bidi.mjs, tests/ci/check-bidi.test.ts | no |
| D12 | first browser shard near its cap (AC9; 12-01 POLY-133 #1) | OPEN | ci.yml 544 `timeout-minutes: 10`; matrix is 2 chromium shards + rate-limit (ci.yml ~490-495). tests/ci/ci-e2e.test.ts:126 pins the cap, not a leg share. Latest run 47147344954 skipped e2e so no fresh timing. No third shard, no time-based split. | M | ci.yml matrix, apps/web/playwright config, tests/ci/ci-e2e.test.ts (new share guard) | architect (cap is a ruling) |
| D13 | INFRA version not moved with the bidi lines (12-01 POLY-134 #3) | CHANGED | The doc now carries current state only (agent rule), so a version-run is no longer wanted. Check INFRA header version vs content is a doc-owner (devops) tidy. | S | docs/INFRA/index.html | no |
| D14 | `svelte-kit sync` before tests/db (11-16, 11-18, 11-21) | FIXED | tests/db/vitest.config.ts:20-22: `oxc: { tsconfig: false }` so the transform reads no tsconfig (POLY-129). Not proven by a fresh-worktree run. The "clearer error" ask (11-21) is moot with the cause gone. | - | - | no |
| D15 | `cairn close` under-counts cost; receiver files one issue per flush (12-02; notes #1) | OPEN | otel_receiver.py 620-650: `resolve_issue` "One resolution per flush"; `_current_branch(branch_repo_root)` at 1906/1970/2022/2611. No receiver commit since POLY-61 (`git log` on the file). POLY-137 missing ux-designer rows: cause not found (I did not look into token-usage.jsonl). | L | scripts/cairn/otel_receiver.py, cairnlib (close/estimate), tests | architect (attribution rule); seceng no |
| D16 | loop-stats suite-time per runner misleads when jobs skipped (notes #5) | OPEN | loop_stats.py 124-181: counts every record in window (`full_suite_runs`, CI-ingested included); no skipped-job exclusion found. | M | scripts/cairn/loop_stats.py, ingest_ci_runs.py, tests | no |
| D17 | two dashboard gates skip on every CI run (notes #2) | OPEN | test_svelte_check_gate.py:87 and test_dashboard_build_reproducibility.py skip when node_modules is absent; the cairn job installs none (cairn job steps ci.yml 28-145: no pnpm install seen). | M | ci.yml cairn job (install dashboard deps) + cache; timing cost | no |
| D18 | cross-file checks only CI caught (notes #3) | OPEN | process item; no mechanism. A narrowed run does not cover another folder's guards. Fix = a "touched-files to guard tests" map in run_tests.py. | M | scripts/cairn/run_tests.py | no |
| D19 | push races, pre-push time (notes #4) | OPEN | .githooks/pre-push exists; time not measured. Rule today is one released pusher at a time (memory). Cannot measure without running it. | S | .githooks/pre-push, docs | no |
| D20 | worktree guard refuses commands naming `.github` (notes #6) | OPEN | .claude/hooks/_test_run_shared.py is the only hook file naming `.github`; refusal text not reproduced (I did not run the refused command). Item: give check-pins/check-run-expr a sanctioned wrapper. | S | .claude/hooks/*, or a pnpm script that wraps check-pins/check-run-expr (settings.json needs the user) | no |
| D21 | `gh pr checks --watch` / `gh run watch` exit early (notes #7) | OPEN | not fixable in the tree; a wrapper script `scripts/ci-wait` polling run status until completed. | S | new script, WORKFLOW line | no |
| D22 | gitleaks: literal secret in a test; not in local gate; CI prints rule/file/line (11-20 #8) | PARTLY FIXED | CI step ci.yml 230-249 runs gitleaks with `--redact`, so the CI print part is done. Local gate does not run it (no gitleaks in .githooks or run_tests.py: grep). Literal in tests/db/second-step-screens.test.ts:306 not re-checked (qa file). | S | .githooks/pre-push or WORKFLOW local-gate list | seceng (fingerprint removal) |
| D23 | actionlint not installed locally (12-01 POLY-133 #4) | OPEN | actionlint only in ci.yml 360-369. | S | .githooks/pre-push or a pnpm script + install note (version/sha as in ci.yml) | no |
| D24 | push guard not tied to push (11-20 #9) | FIXED | cairnlib/hooks_push.py 195-215: the pre-push hook runs guard-push itself and returns not-ok on refusal; parent counts only when it is the author's only issue (POLY-79). | - | - | no |
| D25 | dependency-audit exemption GHSA-fc5q-39xc-vjpf (11-18) | OPEN | pnpm-workspace.yaml 30-34 `ignoreGhsas`, re-check by 2026-12-17 (14 days). I did not query for a fixed picomatch release. seceng's note: both steps narrowing together passes the pin; not changed. | S | pnpm-workspace.yaml or its date; tests/ci/audit-exemption.test.ts | seceng (accept/extend) |
| D26 | `cross-spawn` override removal (12-01 POLY-129 X4) | OPEN | pnpm-workspace.yaml 20-22 still present; waits on eslint range. eslint is `latest` (D9). | S | pnpm-workspace.yaml, lockfile | no |
| D27 | loop caps and commit counts (11-30..12-01: POLY-174 117 commits, POLY-133 68, cap 15) | OPEN | loop_stats.py:41 `DEFAULT_CAPS commits: 15`; counting is all commits, tracker included (no code-only count found). `cairn close` batching not built. | M | scripts/cairn/loop_stats.py, cairnlib close, process/WORKFLOW.md (caps table) | architect/lead (what the cap means) |
| D28 | `hooks.server.ts` `__data.json` branches never match (12-01 POLY-129 #2) | OPEN | apps/web/src/hooks.server.ts lines 51-62, 93, 111, 144 still use `__data.json` suffix sets; `isDataRequest` has no hit under apps/web/src (grep). Web code, but it is a POLY-129 tidy-up on my list. | S | apps/web/src/hooks.server.ts, its tests | seceng (hook is a security gate, fail-safe today) |
| D29 | members route reads all entities' members then filters (12-01 POLY-129 #3) | OPEN | apps/web/src/routes/api/v1/entities/[id]/members/+server.ts:9 `(await myEntityMembers(handle)).filter(m => m.entityId === id)`. | S | that file, ops query in apps/web/src | no |
| D30 | `oxc: { tsconfig: false } as never` unpinned (12-01 architecture review) | OPEN | tests/db/vitest.config.ts:22. Overlaps the harness (qa), but it is vitest config/pins; taken. | S | tests/db/vitest.config.ts + test | no |
| D31 | typecheck in local gate is cache (11-19) | OPEN | no force-clean option found in the gate. Fix = say so in gate template or `--force`. | S | process/WORKFLOW.md or review template | no |
| D32 | test-run guard refuses CI's `unittest discover` for tests/infra/ops (11-29) | PARTLY FIXED | .claude/hooks/_test_run_shared.py:268 `SANCTIONED_DISCOVER_DIRS = ("tests/infra/ops", "tests/infra/operator")`. Not tried with CI's exact command. | S | .claude/hooks/_test_run_shared.py | no |
| D33 | `cairn` test flakes: watchdog attribution under load (11-28) | CANNOT TELL | Needs a parallel run with live sessions (refused by the limits). File tests/test_otel_receiver_watchdog_attribution.py exists? I did not check. | M | scripts/cairn/tests | no |
| D34 | CI-time and billing: unit 1m46 to 5m24 (11-20), db and billed minutes (11-19, 12-01 #2) | PARTLY FIXED | Records now kept per job (ci.yml JOB_START and job-report.mjs). The latest run I could read (47147344954) skipped db/e2e/unit, so no new numbers. Billed minutes still unmeasured. | M | ci.yml, ingest_ci_runs.py | no |

## Ledger from the other sources not assigned to me (left to qa-143)
Flaky/slow tests, harness, container leak (7 criteria), container lock, sign-in waits, redundancy audit, migration fixtures (CHECK/back-fill test rule, 0031), port flake, journal cuts.
One unclear item I did not take: "`ops-status` clearer error" (D14, moot).
Count of rows above: 34. FIXED 3 (D14, D24 plus D13 is CHANGED); recount: OPEN 25, PARTLY FIXED 3, FIXED 2, CHANGED 1, CANNOT TELL 3.

## Not checked
No CI/cost data (token-usage.jsonl, POLY-137 ux-designer rows); no picomatch release lookup; no macOS image-test run; no timing run for e2e shard balance; the 12-01 mail full-width-digit filter (POLY-134 #2) is a backend/mail item I did not locate; WORKFLOW local-gate list not read in full.
