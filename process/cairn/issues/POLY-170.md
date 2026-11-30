---
id: POLY-170
title: Auth memory: cap concurrent hashes
status: done
milestone: POLY-M1
parent: null
blocked_by: []
assignee: backend-lead
labels: [auth, security, infra]
priority: P1
pr: https://github.com/richmosko/polycarpic/pull/169
created: 2026-11-29
updated: 2026-11-29
---

Found by POLY-168's CI (deploy-real) and measured by backend-168 on 2026-11-29; ruled by seceng in `process/cairn/reviews/POLY-168/security-review.md`, section "Auth memory headroom". Severity Medium: an unauthenticated denial of service on sign-in, with no data exposure. It predates POLY-168 and is present on `main`.

Each scrypt run takes about 32 MiB and the sign-in service runs up to four at once. Four sign-ins at the same moment kill the auth container at staging's 192 MiB limit; at three, the spare was 24 MiB on `main` and 8 MiB with the common-password list loaded (one run each, arm64, a stand-in without the pool or listener). Even an unknown email runs scrypt, and four requests from one address get past the 5-a-minute limit. The container restarts in a few seconds and can be killed again. Production's limit is 256 MiB and has not been measured.

Condition from seceng: this lands before any production deploy. The team-lead recommends it as next work, ahead of POLY-169; the order is the Principal's to confirm.

## Acceptance criteria

- [x] At most 2 scrypt runs at once in the sign-in service, around both hash and verify; the wait queue is bounded and a request beyond it gets 503. Shown red with the cap removed. (Proof: `packages/auth/src/hash-limit.test.ts`; `tests/db/auth-hash-busy.test.ts` H3, H7; reds 1a, 2 in `process/cairn/reviews/POLY-170/gate.md`.)
- [x] `UV_THREADPOOL_SIZE` is not used as the control (seceng: it does not replace the cap). (Proof: `git grep UV_THREADPOOL_SIZE -- infra apps packages bin Dockerfile .github` finds nothing; the cap alone holds the peak in `auth-hash-busy` H3.)
- [x] The auth `mem_limit` for staging and production is set from a measurement on amd64 of the real service (pool and listener included) at the cap, with at least 32 MiB spare, and a CI check keeps it there. (Proof: `process/cairn/reviews/POLY-170/capped-amd64.md`; `tests/infra/deploy-real/1-z-auth-memory.test.ts` and `tests/infra/auth-memory-band.test.ts`; run 46320652040.)
- [x] A burst of concurrent sign-ins against the limited container leaves the service up: no OOM kill, excess requests answered 503. Shown on the real-deploy job or an equivalent limited container. (Proof: `1-z-auth-memory.test.ts` in run 46320652040, job `deploy-real`.)
- [ ] An OOM restart of the auth container raises an alert (INFRA). — deferred to POLY-103 by the Principal's decision of 2026-11-29 (`process/DECISIONS.md`); POLY-103 blocks the first production deploy (POLY-164). This loop built the `polycarpic-ops status` line that shows RED on a restart or OOM kill.
- [x] SECURITY records the threat and the control; INFRA records the limits and the measurement. (Proof: SECURITY T-106, C-91, R-36 and §9, and INFRA §2.2, checked in seceng's build review, `security-review.md`.)

## Comments

### @team-lead — 2026-11-29

Feature started. Branch: `feature/poly-170-auth-memory-hash-cap`. The Principal confirmed it as next work and authorized driving it to completion (2026-11-29). backend-168's measurements from POLY-168 are placed at `process/cairn/reviews/POLY-170/measurements-2026-11-29.md`.

### @team-lead — 2026-11-29

PR opened: https://github.com/richmosko/polycarpic/pull/169. Gates: ruling 296bb285 + A1 e71c6cae + A2 bb96125c; tests red 3cfd4c6e; build ed46a067 with devops's part through 9fd60364, gate green 6bc012f3 (tested 5fc05161 locally and by CI dispatch 46320652040, 10/10 green); verdict ad8052eb: pass with criterion 5 pending. Head-match reports one path since the tested sha: `tests/db/auth-hash-busy.test.ts` (e977aada, the ROLLBACK assert from gate "Red 5"); this PR's CI run is its first in CI. The merge waits for the Principal's decision on the alert (criterion 5). Finish gate: cairn Python suite run serially, 2017 OK (known parallel flake, POLY-143).

### @team-lead — 2026-11-29

The Principal decided on 2026-11-29: both alerts are deferred to POLY-103, which blocks POLY-164 (first production deploy; already listed there); R-36 accepted (`process/DECISIONS.md`). Criterion 5 is marked deferred.

### @team-lead — 2026-11-29

Validate passed; merging via PR #169 once its CI run is green. Criterion 5 is deferred to POLY-103 by the Principal's decision. Closing.

### @team-lead — 2026-11-29

Staging, 2026-11-30 (the Principal's session, INFRA §8.15; the team-lead ran the box steps with the Principal's go-ahead and key). Installed bundle git-064e7429baa2 → git-bc3dd2d79821 after the review the refusal prints (11 infra files: the six provider files and the mem_limit pin). provision --stage host: 12 changes, all provider files written off, no env file changed. provision-check exit 3: no FAIL, six WAITs, all for prod. Timer started 00:53Z, poll at 00:55Z, web, auth and worker healthy by 00:56:55Z; status GREEN on bc3dd2d. The recovery step was not needed and stays untested. Auth container: memory.max 268435456, memory.swap on the host none, RestartCount 0, oom_kill 0, memory.peak 106 MiB at idle after start (no burst was run against staging; the under-load figure is CI's 197.2 MiB).
