---
id: POLY-184
title: CI and test follow-ups 2
status: done
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [.github/workflows/ci.yml, infra/ci/**, tests/**, scripts/**, package.json, eslint.config.js, .claude/skills/finish-feature/**, docs/INFRA/**, docs/SECURITY/**, process/WORKFLOW.md, process/cairn/reviews/POLY-184/**, process/cairn/reviews/POLY-150/build-review.md, Dockerfile, .dockerignore, process/cairn/issues/POLY-184.md, process/cairn/issues/POLY-187.md, process/DECISIONS.md]
labels: [ci, tooling]
priority: P3
pr: https://github.com/richmosko/polycarpic/pull/194
created: 2026-12-03
updated: 2026-12-03
---

Follow-ups from POLY-143 and POLY-186. Scope set by the Principal on 2026-12-03: catch CI failures locally (A) and shorten CI runs (B). The local test harness items and the items left open moved to POLY-187. Evidence: `process/cairn/reviews/POLY-143/inventory-qa.md`, `inventory-devops.md` and `deploy-real.md`.

## A. Catch CI failures locally

- [x] `pnpm pre-pr` builds the image and runs `infra/ci/image.sh check` against it, or says by name that it did not.
- [x] A check finds every workflow that calls a shared `infra/ci` script and compares their setup steps (`tests/ci/shared-script-setup.test.ts` covers `image.sh`; extend it to the other shared scripts or state why not).
- [x] A check, or a pre-pr step, runs the tests that read a changed file by name (the POLY-100 pin test read `build.yml` as text and missed a host `node` call in the privileged job).
- [x] `/finish-feature` skips the cairn suite when `pnpm pre-pr` was green on the same sha (the skill's text is pinned by tests: red test first). Agreed by the Principal, 2026-12-03.
- [x] ESLint covers `tests/ci` and `tests/db`.
- [x] `tests/db/web-server-limits.test.ts` builds `@poly/web` itself or fails by name when the build is missing.
- [x] `process/cairn/reviews/POLY-150/build-review.md` line 157 no longer quotes a dummy secret.
- [x] `infra/ci/slot-waits.mjs` line 2: the usage comment shows the three arguments the script takes.
- [x] A test pins that pre-pr's `full log:` line sits inside each failed step's own section.
- [x] WORKFLOW's CI-dispatch note says a second `workflow_dispatch` on a branch cancels the first.

## B. Shorter CI runs

- [x] The `image` job (867 to 899 s on POLY-143's last runs) is shorter, with before and after figures from CI; any check removed or narrowed has seceng's review and the Principal's word first.
- [x] `deploy-real` (775 s on run 47193564807; its "Real deploy" step about 600 s) is shorter, or the decision to leave it is recorded with the reason; same rule for any check removed.
- [x] Buildx cache for the image jobs in `ci.yml`, or the reason it is refused. The privileged `build` job in `build.yml` keeps `no-cache` and gains no step.
- [x] The limit-tests e2e leg (138 s in CI for 3 tests; 82 to 107 s before): the setup cost is found and cut, or explained.

## Comments

### @team-lead — 2026-12-03

Decided by the Principal (2026-12-03, at the close of POLY-143): build the `/finish-feature` skip of the tracker suite when `pnpm pre-pr` is green on the same sha. It is no longer an open question here. Also agreed as a working rule, not a build item: a hand-started CI run is for loops that change CI or its scripts, or a first full run of a large change; a small tested fix on an already-green branch goes straight to the PR.

Found at the close of POLY-143: the telemetry receiver test file showed two separate timing faults in one day (the flush test, d7fc9c33; the session-vanish race, fixed in 7f615fea). If a third appears, review that file's timing-dependent tests as a set.

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-184-ci-and-test-follow-ups-2`. POLY-186 (PR #193) merged first; its criterion 5 is ticked here from `build` run 47234474508 on 4bb013c6.

Placed from devops-engineer's hand-off of 2026-12-03 (POLY-143, the withdrawn F9): two `vite build` runs of `apps/web` on one tree give 458 files, 451 byte-identical and 7 that differ, all from three random tokens: the build time (`version.json`, its `.br` and `.gz`, the `x-sveltekit-version` header in `build/server/chunks/internal.js`, and the `version.json` etag in `build/adapter-node.js`), the global name `__sveltekit_` plus six random characters (`build/server/chunks/instance.js`), and rolldown's `ROLLDOWN_FILE_URL_` ids (one `.map` file). Any later byte comparison of two web builds has to normalise these three first. Other route sets were not measured.

### @team-lead — 2026-12-03

Scope confirmed by the Principal, 2026-12-03: groups A and B; the harness items and the left-open items moved to POLY-187. The Principal also gave the word to drive this loop to its merge. Estimate before inventory: $80 to $120. Standing limits: the Compose pin is not changed; nothing is added to the privileged `build` job in `build.yml`; no scanner ignore; any check removed or narrowed comes to the Principal first.

### @team-lead — 2026-12-03

Lead decisions after the inventory (02506e3b) and seceng's conditions (964b4fe2). Nothing here removes or narrows a check, so nothing goes to the Principal.

- A1 to A10: build all. A1 runs by default when the diff turns the image key on and Docker answers; `--no-image` skips it; when it does not run, pre-pr names the image steps not run and the image is not reported green (S1 to S6). Trivy is not added to pre-pr in this loop; pre-pr says so by name.
- A1 and A4 share one record design. devops writes the record format to `process/cairn/reviews/POLY-184/record-format.md` and seceng reads it against S11 to S14 before either is built.
- B1 image job: build option (a), the backup tests as a parallel job. No check is dropped, moved behind a new `if:` or reduced to fewer images (S20). The container-test step's per-file times are read from the log and recorded; no cut there in this loop unless it is parallelism only.
- B2 deploy-real: leave it. Recorded reason: about 266 s is the required health window (floor pinned by B6), the rest is real deploy, kill and restore cases; S21 refuses a window override. No split.
- B3 buildx cache: refused for this loop. Reason: about 100 s per job saved, against ending the cold `--no-cache --pull` build on every PR, a main-scope cache every PR reads (seceng's B1 reading), and a new action pin. `image.sh build` and `build.yml` are unchanged. A pin holds S15 and S16's "build.yml restores nothing and never calls image.sh build" so a later loop cannot add it quietly.
- B4 limit leg: measure from the log first; cut setup only (S24), or record the explanation.

Not decided here: anything about the Compose pin, the harness (POLY-187), or the privileged build job.

### @team-lead — 2026-12-03

PR opened: https://github.com/richmosko/polycarpic/pull/194. Awaiting Validate. Recorded lead decisions for this loop: deploy-real left as it is; buildx cache refused; limit-tests leg explained and left; the A3 reader step keeps the fail-closed selection and runs no file twice; seceng's F11 and F14 filed on POLY-187.

### @team-lead — 2026-12-03

Validate passed; merging via PR #194 on the Principal's word for this loop. Closing. PR run 47249877516 on 43947fc4: all 14 jobs green.
