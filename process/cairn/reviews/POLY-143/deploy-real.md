---
kind: finding
issue: POLY-143
author: devops-engineer
---

# deploy-real: where the "Real deploy" step's 600 s goes (run 46790526575, job 143151833617; same shape on run 46808101879)

Source: the step's log with timestamps (vitest per-file lines), `tests/infra/vitest.deploy-real.config.ts`, `tests/infra/deploy-real/2-rollback.test.ts`, `infra/ops/lib/stack.py`. Nothing run, nothing built.

## Timeline (step 01:54:41 to 02:04:45, 604.6 s; the five files run one after the other, in name order, by config)

| phase | file | seconds | work or wait |
|---|---|---|---|
| first deploy of staging on the real box (install tool, build/push/offer a release, exit 4 then exit 0 healthy, second poll) | 1-first-deploy | 103 | work (largest single step 21.8 s release build/push, 6.9 s first-deploy refusal) |
| web served by the real app; Postgres restart under running services | 1-web-served | 31 | work, includes a 60 s allowance never used |
| auth memory burst: 12 rounds each at staging's and prod's compose limit, about 3 s a round | 1-z-auth-memory | 79 | work, 24 rounds of 200 requests by design (POLY-170) |
| C28 (SIGKILL a deploy after its `up`, re-poll) and B7 (restore fails, services stopped) | 2-rollback, two cases | about 124 (file 390 s minus the 266 s case; the two cases are not timed apart) | mixed; each waits on real container starts and stops, I did not split them |
| **the rollback case: release 2's web never answers** | 2-rollback, one case | **266** | **a wait on a timeout (below)** |
| a poll that skips the quarantined digest | 2-rollback | 0.4 | work |
| sweep of the kept log | 3-sweep | 0.02 | work |

So 266 s (44%) is one wait, 124 s (21%) is two kill/restore cases, 213 s (35%) is part 1.

## The wait

The rollback case offers a release whose web never answers and polls once. The deploy tool gives the candidate `HEALTH_WAIT = 120` s (`infra/ops/lib/stack.py:12`, used by `wait_healthy` at line 78, polling every 5 s). The test insists on that: `2-rollback.test.ts:104` asserts the poll took **at least 120 s** (B6, "a poll that gave the candidate no window ... is not the case under test"), and line 103 allows 360 s. After the window the tool restores release 1 and waits for it to be healthy again (same function, up to another 120 s; the worker needs its own first health report, about 60 s by the test's comment). That adds up to the measured 266 s: roughly 120 s waiting for a web that will never answer, about 140 s to take it down, bring release 1 back and see it healthy. It is a real timeout wait, not computation. The case under test is the production rollback.

## The cheapest changes, and what each costs

1. **Cut the window in the test run only (about 100 to 190 s saved).** Let the test set a shorter `HEALTH_WAIT` (and the restore wait) through an env var, and relax the 120 s floor to the shorter value. Touches `infra/ops/lib/stack.py` (the deploy path: the rollback window, a production constant; an env override there is a knob an attacker or a bad env file could use to shorten the window in production), `tests/infra/deploy-real/2-rollback.test.ts`, and the ops tests that pin 120 (`tests/infra/ops/test_deploy_budget.py`, `test_deploy_probe.py`). Needs seceng and the architect: the whole point of T-real is that the production window is exercised on a real box, and the ruling that made 120 s the floor (POLY-100/160 B6) would be changed. I would not do this.
2. **Split part 2 onto its own runner (about 110 to 215 s saved on the job's wall time; costs about 4 billed minutes per run).** Run `1-first-deploy` + `2-rollback` in one job and `1-web-served` + `1-z-auth-memory` in another. Each job pays its own installs and the two image builds (about 140 s), so the longer job is about 100 + 140 + 103 + 390 s = about 730 s against 760 s now: **almost no gain**, because the builds and first-deploy repeat. Not worth it.
3. **Trim the memory burst (up to 40 s).** 12 rounds each for two compose files; the test's own numbers show the peak settles by round 3 to 4 (172 to 181 MiB), the later rounds repeat. Fewer rounds changes what POLY-170 proved (a limit under a sustained burst); security-adjacent (container memory limit) and small. Needs seceng. Not recommended for 40 s.
4. **Do not make it faster; take it off the critical path (no change to the test).** `deploy-real` runs only when deploy files change (3 of the last 4 full runs). On those runs it is the longest job (747 to 761 s) against `db` 456 to 556 s and `e2e chromium-1` 459 to 563 s. Whatever is saved below about 560 s buys nothing, so the most any change to this step can buy is about 3 minutes per run, on the runs that touch deploy files. The step's two slow parts are real timeouts that the rollback ruling requires.
5. **Pre-step work, not in the 600 s but in the job (about 105 s):** `Build the Postgres and Caddy derivatives` (97 to 110 s here) is also built by the `image` job (76 s on run 46774037774). A shared build or cache would remove one of the two. Touches ci.yml (deploy-real and image jobs) and infra/ci/image.sh; no deploy-path code; the `image` job's pins and Trivy gate stay as they are. S to M.

## Recommendation
Leave the step as it is: the 600 s is two real waits plus real container work, it is on the critical path only on deploy-touching runs, and the one way to shorten it (a test-only window) puts the rollback window itself in question, so it goes to the architect and seceng, not to this loop. If something is done: item 5, which needs no ruling.

## Not measured
Split of C28 against B7 (not timed apart in the log); how much of the 140 s restore is the worker's first health report; the `deploy-real` times on runs where deploy files did not change (the job skips); billed minutes.
