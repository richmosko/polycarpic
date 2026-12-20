# POLY-187 inventory

Checked against the tree at 01abac39c (branch `feature/poly-187-ci-and-test-follow-ups-3`), 2026-12-20. Nothing was built or run: each state rests on a grep, a read or the git log, named in the evidence column. "Unverified" marks a row where the tree shows no change but I did not reproduce the symptom.

**55 rows: 13 met, 20 build now, 4 needs a decision, 18 stays filed.**

Sources: B = body section, C = comment (date), A = added by the lead this turn.

| # | Item | Source | State | Evidence | Size / files |
|---|---|---|---|---|---|
| 1 | Sign-up seeds through the `sql.ts` worker, one owner per describe | B Local harness | stays filed | `tests/db/auth-signup-invite.test.ts` unchanged in shape; a speed tidy, nothing red | — |
| 2 | Host-psql fallback needs psql >= 16 or removal | B Local harness | build now | `tests/db/helpers/pg.ts:63` still runs host `psql` with no version check | S: `tests/db/helpers/pg.ts` |
| 3 | `tests/infra/image` on macOS, two runs failed different tests | B Local harness | stays filed | No later evidence; the dev machine is now the Mac Mini under Colima, so the 2026-11-15 laptop symptom may be gone. Re-measure only if it recurs | — |
| 4 | Two runners on the browser suite, or a named runner per stage | B Local harness | needs a decision | WORKFLOW names no browser-suite slot (grep empty); the one-container-suite rule lives in agent briefs only | lead's: see Decisions |
| 5 | Harness container labels, orphan reaping, exit hooks, `pnpm` cleanup script | B Local harness | build now | Only `tests/infra/backup/laptop.ts:48` labels its scratch containers; no reaper script in `package.json` | L: `tests/infra/**`, `tests/db/helpers/pg.ts`, `apps/web/tests/e2e/serve.ts`, `package.json` |
| 6 | db job same-day median / second Postgres cluster | B Left open; C 2026-12-10, 12-11 | met | Moved to POLY-214 (done) | — |
| 7 | `infra/ci/*` ships in the runtime image | B Left open | build now | `Dockerfile:36` runs `/app/infra/ci/bundle-packages.mjs`; `.dockerignore` has no `infra` entry | S: `Dockerfile`, `.dockerignore` (seceng reads the diff) |
| 8 | Compose pin 5.7.1 vs Docker 5.8.1 on the Mac | B Left open; A (POLY-188 12-09) | needs a decision | `infra/deploy/compose-version` = 5.7.1; `scripts/setup-dev-machine.sh:57-61` only prints a note | see Decisions |
| 9 | Other open rows of the two POLY-143 inventories | B Left open | stays filed | Not re-read; the container-suite lock and loop caps were taken by later issues | — |
| 10 | F11: shared `polycarpic:ci` tag across worktrees | B POLY-184 | build now | `infra/ci/pre-pr.mjs` has no image-id or iidfile match (grep empty). Unverified that the check reads the tag | S: `infra/ci/pre-pr.mjs`, `tests/ci/pre-pr-*.test.ts` |
| 11 | F14: layers covering step matched on the whole `run:` body | B POLY-184 | build now | `infra/ci/pre-pr.mjs:432` matches `^pnpm exec vitest run tests/layers$`; `ci.yml:259` step is multi-line; fixture `tests/ci/pre-pr-readers-lint-covered.test.ts:37` uses a one-line body | S: `infra/ci/pre-pr.mjs`, that test |
| 12 | `lint` job cap 10 min against 7 m 51 s | B POLY-229/230 | build now | `ci.yml:14` `timeout-minutes: 10` | S: `.github/workflows/ci.yml`, INFRA |
| 13 | No test makes the provision build time out first | B POLY-229/230 | build now | Retry at `tests/infra/provision/box.ts:35-42`; no test file names ETIMEDOUT | S: `tests/infra/provision/` |
| 14 | Timing margins: measure pool 2/4/8, sweep elapsed-time asserts | B POLY-229/230 | build now | 70 elapsed/toBeLessThan hits across `scripts/cairn/tests` and `tests/ci`; the measurement needs CI runs | M: `scripts/cairn/tests/**`, `tests/ci/**`, `scripts/cairn/otel_receiver.py` |
| 15 | `SELF_STOP_MARGIN` goes to a job summary `gh` cannot read | B POLY-229/230 | build now | `test_otel_receiver_self_stop.py:675-678` writes `GITHUB_STEP_SUMMARY` | S: that test file (with row 14) |
| 16 | `/finish-feature` skips the metrics sync silently when the folder is no worktree | B POLY-229/230; C 12-15 (2), 12-16, 12-17 (1) | build now | `SKILL.md:78` "Skip silently"; hook at `.claude/settings.json:61` sends errors to /dev/null | S: `.claude/skills/finish-feature/SKILL.md`; the hook line is `settings.json`, which needs the user's `!` command |
| 17 | e2e `providers.spec.ts:209` reset-page alert once | C 12-04 | stays filed | One occurrence; line 209 is now a different test | — |
| 18 | `pre-pr-gitleaks` "leading v" test: flake locally, 4.7-5.4 s against 5 s on the Mac | C 12-04, 12-06 (2) | build now | `tests/ci/pre-pr-gitleaks.test.ts:170` unchanged | S: that file (with row 14) |
| 19 | `errOf` reads `code`/`name` outside a try | C 12-06 (3) | met | `packages/config/src/log.ts:103-109` call sits inside try/catch | — |
| 20 | Uploader WAL race | C 12-06 | met | Fixed in POLY-64, `uploader.test.ts:12` pauses Postgres | — |
| 21 | Vite cache dir race across three web test files | C 12-06 (1) | met | `apps/web/vitest.config.ts:9` per-process temp cacheDir; POLY-252, PR #272 | — |
| 22 | pre-pr does not run the unit job or lint a test file | C 12-06 (2) | stays filed | Not re-measured; pre-pr plan mirrors CI steps by the changes filter | — |
| 23 | `renovate-check` red three weeks running (1 problem entry) | C 12-08 | build now | Only POLY-138d commits touch the check; run state not read (no `gh` call made). Diagnose first | S: `infra/renovate/check-report.sh`, `.github/workflows/renovate-check.yml` |
| 24 | `SET ROLE` without reset in two older db files | C 12-08 | build now | `ledger-chain-verify.test.ts:40,84`; `ledger-mirror.test.ts:108` (was 91) | S: those two files, `tests/db/helpers/sql.ts` header |
| 25 | Image job ETIMEDOUT: build the box once with a retry | C 12-09 | met | `box.ts:35` retry (POLY-229); the CI-step idea is superseded | — |
| 26 | Drill tests type the trigger count (56, 100) | C 12-09 | met | POLY-188 12-09 says "now derived"; no typed count in `drill.test.ts` or `ledger-check.test.ts` | — |
| 27 | `check_dist_freshness.py` shows a Node trace when dashboard `node_modules` is absent | C 12-09 | build now | No `npm ci` hint in the file (grep empty) | S: `scripts/cairn/check_dist_freshness.py` |
| 28 | No test for `setup-dev-machine.sh` and `port-to-mini.sh`; ssh-agent step never run | C 12-09 | stays filed | No test file names either script; the end-to-end run needs the user's Mac | — |
| 29 | POLY-110 db suite-time delta never measured | C 12-09 | stays filed | Stale: POLY-214 split the db job since | — |
| 30 | `hooks.server.remote.test.ts` signed-in case names a public path | C 12-09 | build now | `:29` lists `/dashboard` in a loop; whether the signed-in case itself names a gated path was not read | S: `apps/web/src/hooks.server.remote.test.ts` |
| 31 | Backup suite cannot run on the Mac (Colima mount); name it CI-only; seed read trigger | C 12-10 (1); A (POLY-188 12-09) | needs a decision | Backup tests use `mkdtemp` under `tmpdir()` (`artifacts.ts:21`, `laptop.ts:40`), a path Colima refuses | see Decisions |
| 32 | actionlint SC2337 at the `grep -q` pipes | C 12-10 (2); A | met | `grep -q` in `ci.yml` appears once (`:514`, reads a file, no pipe); none in `release.yml`. The four pipes are gone | — |
| 33 | Per-row insert loops in tests (review shape) | C 12-10 (3) | stays filed | A review habit; the S14 case was rewritten at d7624065 | — |
| 34 | db job 872 s vs 751 s, needs a control | C 12-10 (4) | met | POLY-214 | — |
| 35 | Walk app: tracked option for the MFA secret line in `serve.ts` | C 12-14 | build now | `apps/web/tests/e2e/serve.ts` writes secrets for fixed users only (`:131-194`); no env flag | M: `apps/web/tests/e2e/serve.ts`; seceng confirms CI/deploy can't set it |
| 36 | `custodial-create.spec.ts:270` flake once | C 12-15 | stays filed | Unproven, one run | — |
| 37 | e2e layout lesson: assert position vs neighbours, not width | C 12-15 | stays filed | A note for the next e2e review; nothing to build | — |
| 38 | ghcr.io 400 on a docs-only push, siblings job | C 12-15 | stays filed | One occurrence | — |
| 39 | Drill: generic migration-record-matches-head check | C 12-15 (1) | stays filed | seceng ruled the gap bounded and fail-closed | — |
| 40 | Standing lists a trigger/definer migration touches: write down once | C 12-15 (2) | needs a decision | Seven places named; no single list exists | see Decisions |
| 41 | One shared entity-create fixture for 50 test files | C 12-16 (1) | stays filed | Touches about 50 files across every db and e2e area; overlaps any other loop in `tests/` | — |
| 42 | e2e worker address stride: 4096 per index, 32 indexes | C 12-16 (1b) | build now | `client-address.ts:22` still `workerIndex * 4096` | S: `apps/web/tests/e2e/client-address.ts` and its test |
| 43 | `test_otel_receiver_hardening` never-binds race | C 12-16 (2), 12-19 | met | Fixed at 8d8fd2877 (POLY-256) | — |
| 44 | `rclone` built from source until a release carries x/net 0.64.0 | C 12-16 | stays filed | Waits on upstream; `tools.Dockerfile:7` states the exit | — |
| 45 | Token costs misfiled when two loops run side by side | C 12-16 (2); A (`loop-stats`/`close` windows, POLY-231 $1.15 vs POLY-254 $29) | build now | Receiver is branch-first via git in the repo root (`otel_receiver.py:22,595`); `loop_stats.py` cuts by time window (`:85-99`). Both causes need a measured repro | M: `scripts/cairn/otel_receiver.py`, `scripts/cairn/loop_stats.py`, `scripts/cairn/cairn` close path |
| 46 | `offers-signup.test.ts` SC 7.3 `step_up_required` once | C 12-16 | stays filed | Cause unknown, one local run | — |
| 47 | Metrics folder not a worktree on the Mac Mini | C 12-15 (2), 12-16 | met | Reconnected 12-17 (b23fe250). The skill warning is row 16 | — |
| 48 | Docker Hub refused the runners' shared login; fallback registry | C 12-16 | stays filed | Outage 2026-12-16 only | — |
| 49 | `test_print_pdf_cleanup` DevTools failure | C 12-17 (2) | met | POLY-264, PR #272 | — |
| 50 | Staging runbook Docker dry-run needs sudo (INFRA §8) | C 12-17 (2) | stays filed | Wording only if the step is written there; not checked | — |
| 51 | `setup-dev-machine.sh` installs the pinned Compose and CI's shellcheck | A (POLY-188 12-09) | build now (after row 8 is decided) | `scripts/setup-dev-machine.sh:33,57-61`; `infra/ci/install-compose.sh` already installs the pin in CI | S: `scripts/setup-dev-machine.sh` |
| 52 | `token-chart-logic.ts` comment says milestone bars follow creation order | A (today) | build now | `scripts/cairn/dashboard/src/lib/token-chart-logic.ts:122`; a comment edit still needs the dist rebuild and freshness check | S: that file and `scripts/cairn/dashboard/dist/**` |
| 53 | `test_test_run_hooks.py` errored once in a full run, passed alone | A (today) | stays filed | One occurrence; a second makes it a class | — |
| 54 | POLY-252 Vite cache item | A (today) | met | Same as row 21 | — |
| 55 | POLY-264 print-pdf item | A (today) | met | Same as row 49 | — |

## Decisions

- **Row 4, browser-suite slot (lead).** Recommend naming one runner per stage in WORKFLOW (qa at tests-red and build-green, the lead at finish), the same rule the agent briefs carry. Making two runners safe is a harness change for a case the rule already prevents.
- **Rows 8 and 51, Compose pin (Principal; touches checksums, staging, fixtures, INFRA).** Recommend keeping 5.7.1 and having `setup-dev-machine.sh` install the pinned release beside Docker's, as CI does. Moving to 5.8.x is unmeasured against the policy lint and buys nothing.
- **Row 31, backup suite on the Mac (Principal or lead).** Recommend naming it CI-only in the gate list, plus a rule that a chart or seed change reads `ledger-seed.ts`. A Colima mount entry is a machine tweak that CI would not exercise.
- **Row 40, standing lists (architect).** Recommend a test in `tests/db` that fails when a trigger or definer is added without each list changing, over a prose list in ARCH that goes stale.

## Proposed loops (files disjoint)

1. **Loop A, test and CI hygiene. Light, about $15-25.** Rows 2, 10, 11, 12, 13, 14, 15, 18, 24, 30, 42, and 7 if the lead accepts a seceng read of the Dockerfile diff (then Standard). Files: `tests/db/**`, `tests/ci/**`, `tests/infra/provision/**`, `infra/ci/pre-pr.mjs`, `.github/workflows/ci.yml`, `apps/web/src/hooks.server.remote.test.ts`, `apps/web/tests/e2e/client-address.ts`, `scripts/cairn/tests/**`, `scripts/cairn/otel_receiver.py` (row 14 only if the pool size changes). Row 14's measurement needs CI runs, so it is the long pole.
2. **Loop B, dev machine and tooling. Light, about $8-12.** Rows 16 (skill; the hook line goes to the user), 27, 51, 52, 23, and 31/40 once decided. Files: `scripts/setup-dev-machine.sh`, `scripts/cairn/check_dist_freshness.py`, `scripts/cairn/dashboard/**`, `.claude/skills/finish-feature/SKILL.md`, `infra/renovate/**`, `.github/workflows/renovate-check.yml`.
3. **Loop C, loop-cost attribution plus walk-app flag. Standard, about $25-40.** Rows 45 and 35. Files: `scripts/cairn/otel_receiver.py`, `scripts/cairn/loop_stats.py`, `scripts/cairn/cairn*` and `apps/web/tests/e2e/serve.ts`. Overlap warning: loop A's row 14 may touch `otel_receiver.py`; if so, split row 14's pool measurement into loop C. Row 35 needs seceng's read of the flag.

Leave out: row 5 (L, a harness design with its own tests; file as its own issue, Standard, about $40-60), row 41 (50 files, collides with any parallel loop) and every "stays filed" row above.

Rows touching `.claude/settings.json` (16) need the user's one command, so nothing in the loops lands there.
