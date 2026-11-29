# POLY-170 gate 4 verdict (architect-170)

**Verdict: pass.** One acceptance criterion, the OOM-restart alert, is deferred to POLY-103 by the Principal's decision (2026-11-29). It is not passed. Built sha: `5fc05161` (gate.md @ 6bc012f3, CI dispatch 46320652040, 10/10 green). The test-only follow-up `e977aada` (Red 5) is included. Origin head when read: 38af3241. Reviews: security-review.md approves the ruling, the build, devops's part and the gate (@ 51c67c04). design-review.md passes (@ c5beeb08), with F1 fixed @ e42f285c.

## Against the ruling

| axis | result | evidence |
|---|---|---|
| R1 seam: `emailAndPassword.password` = limited library functions; list check before the slot | met | `options.ts` diff; gate Red 7 (list check moved after the hash → red); Red 9 (scrypt import scan) |
| R2 ticket before `getSession` and the transaction; 9 marked routes; 2 per address; abort frees; `AUTH_POOL_MAX = 10` | met | `handler.ts` (ticket after the route and client-IP checks, before `dispatch`), `route-policy.ts` (9 marks), `startup.ts`, `http.ts`; Reds 1b, 3, 6, 8 |
| R3 constants in one file; byte-equal 503; writes nothing; one log line a minute; pages check the code first | met | `hash-limit.ts` (2/4/2/2000/2); Red 4 (H9); Red 5 with `e977aada` (ROLLBACK pinned); Red 10; design-review @ c5beeb08 |
| R4.1 unit, red with cap ∞ | met | Red 1a, 7 of 16 |
| R4.2 route (H3 rows, H7, H9, H10, H12, completeness) | met | `tests/db/auth-hash-busy.test.ts` 39/39; Reds 2, 2b, 3, 4, 5, 7, 8 |
| R4.3 static scan H2(a)(b)(c) | met | `common-password.test.ts`, `common-password-sites.json`; Reds 8, 9 |
| R4.4 burst on the real deploy, at both limits | met | 46320652040: staging and prod 256, 12 rounds, no kill, `oom_kill` 0, spare 74.9 / 76.7, band 91.9 / 93.8, sign-in 200 after |
| R4.5 pages | met | `apps/web/src/auth-busy.test.ts`; design-review |
| R5 order, margin, `deploy` filter | met | `baseline-amd64.md` before the build; `capped-amd64.md`; `changes.mjs` (the cases are in `tests/ci/deploy-key.test.ts`, the existing test of that key, not `changes.test.ts`) |
| R6 paths | met, with the additions below | `git diff --stat main...` |
| R7 rollout (b), status line, alert | (b) and status line met; alert pending | INFRA §8.15 (recovery step written and marked untested); `infra/ops/status/02_app.py`, `tests/infra/ops/test_status.py` |
| A1 log schema, four fields | met | `log.schema.json`, `log.test.ts`; Red 10 |
| A2 staging 256m, round-6 band as one pure function, one no-cap run | met | `staging.yml`, `compose-allow.json`; `tests/infra/deploy-real/band.ts`, `tests/infra/auth-memory-band.test.ts`; no-cap run 46319952650 failed high at 162.2 / 160.2 |

## Against the acceptance criteria

| criterion | result | evidence |
|---|---|---|
| ≤ 2 scrypt runs, hash and verify, bounded queue, 503 beyond, red with the cap removed | passed | R4.1, R4.2; Reds 1a, 2, 2b |
| `UV_THREADPOOL_SIZE` not the control | passed | not set anywhere in `infra/`, `apps/` or `packages/` (grep) |
| `mem_limit` from an amd64 measurement of the real service at the cap, ≥ 32 MiB spare, CI check | passed | A2: 197.2 max, 58.8 spare at 256m; the standing burst check in `deploy-real` |
| burst leaves the service up, excess answered 503 | passed | 46320652040 table (3036 and 3124 busy 503s, 0 kills) |
| an OOM restart raises an alert | **deferred to POLY-103 by the Principal's decision** (2026-11-29; DECISIONS "2026-11-29 — Auth alerts deferred to POLY-103"). H23's conditions are built in this loop: the CI burst check with its no-cap run, and the status line. The POLY-103 slice blocks the first prod deploy | R7 |
| SECURITY records the threat and control; INFRA the limits and the measurement | passed | SECURITY T-106, C-91, R-36 (approved @ 51c67c04); INFRA §2.2 auth limit, §8.15 |

## Beyond R6 (accepted)
- `apps/web/tests/e2e/auth-busy.spec.ts`: the browser e2e spec of the busy state.
- `apps/web/playwright.config.ts`: `workers: 2`. Every browser shares one address, so a third worker would meet the real H15 refusal.
- `tests/ci/deploy-key.test.ts`: the filter cases. `tests/ci/db-areas.test.ts`. `packages/config/src/log-seceng.test.ts`. The design screens under `docs/DESIGN/**`.
- **Red 5:** a fault that skipped the rollback left the H10 row tests green, because the library hashes before it writes. `e977aada` asserts the refused request's transaction ends in `ROLLBACK`. `/reset-password` runs in no transaction of ours, so there the library's order is the only guard, and the token test pins it.

## Only the box can show
- The auth peak on staging after the deploy: `memory.peak` and `memory.events` read once (needs the user's SSH key and go-ahead).
- INFRA §8.15: the 256m rollout with the operator present, and the recovery step (re-run `install.sh` at `<previous>`), which is still untested.
- The status line's RED on a real restart.

## Follow-ups (for the team-lead to file or place)
- The alert, deferred by the Principal: the POLY-103 slice (restart/OOM ping and the busy email), with its edge blocking the first prod deploy (H23); and R-36's approver (H25).
- The later-prod-limit-change gap in the guard's rollback (H24).
- Other auth routes still wait on the pool with no deadline. This was there before the loop and is out of scope (§I F1).
- People behind one home address share two places (H15); watch for real users meeting the busy answer.
- The local e2e Postgres containers left running (gate.md); cause not measured.
- The sign-in-failure alert (more than 20 in 10 minutes) is not built (SECURITY).

ARCH: the `packages/auth` row gives the limiter, and the sign-in service's memory paragraph (local commit 269f6fc7) gives the 256 MB caps and the A2 figures (this commit).
