---
id: POLY-184
title: CI and test follow-ups 2
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
paths: [.github/workflows/ci.yml, infra/ci/**, tests/**, scripts/**, package.json, eslint.config.js, .claude/skills/finish-feature/**, docs/INFRA/**, docs/SECURITY/**, process/WORKFLOW.md, process/cairn/reviews/POLY-184/**, process/cairn/reviews/POLY-150/build-review.md, Dockerfile, .dockerignore, process/cairn/issues/POLY-184.md, process/cairn/issues/POLY-187.md, process/DECISIONS.md]
labels: [ci, tooling]
priority: P3
pr: null
created: 2026-12-03
updated: 2026-12-03
---

Follow-ups from POLY-143 and POLY-186. Scope set by the Principal on 2026-12-03: catch CI failures locally (A) and shorten CI runs (B). The local test harness items and the items left open moved to POLY-187. Evidence: `process/cairn/reviews/POLY-143/inventory-qa.md`, `inventory-devops.md` and `deploy-real.md`.

## A. Catch CI failures locally

- [ ] `pnpm pre-pr` builds the image and runs `infra/ci/image.sh check` against it, or says by name that it did not.
- [ ] A check finds every workflow that calls a shared `infra/ci` script and compares their setup steps (`tests/ci/shared-script-setup.test.ts` covers `image.sh`; extend it to the other shared scripts or state why not).
- [ ] A check, or a pre-pr step, runs the tests that read a changed file by name (the POLY-100 pin test read `build.yml` as text and missed a host `node` call in the privileged job).
- [ ] `/finish-feature` skips the cairn suite when `pnpm pre-pr` was green on the same sha (the skill's text is pinned by tests: red test first). Agreed by the Principal, 2026-12-03.
- [ ] ESLint covers `tests/ci` and `tests/db`.
- [ ] `tests/db/web-server-limits.test.ts` builds `@poly/web` itself or fails by name when the build is missing.
- [ ] `process/cairn/reviews/POLY-150/build-review.md` line 157 no longer quotes a dummy secret.
- [ ] `infra/ci/slot-waits.mjs` line 2: the usage comment shows the three arguments the script takes.
- [ ] A test pins that pre-pr's `full log:` line sits inside each failed step's own section.
- [ ] WORKFLOW's CI-dispatch note says a second `workflow_dispatch` on a branch cancels the first.

## B. Shorter CI runs

- [ ] The `image` job (867 to 899 s on POLY-143's last runs) is shorter, with before and after figures from CI; any check removed or narrowed has seceng's review and the Principal's word first.
- [ ] `deploy-real` (775 s on run 47193564807; its "Real deploy" step about 600 s) is shorter, or the decision to leave it is recorded with the reason; same rule for any check removed.
- [ ] Buildx cache for the image jobs in `ci.yml`, or the reason it is refused. The privileged `build` job in `build.yml` keeps `no-cache` and gains no step.
- [ ] The limit-tests e2e leg (138 s in CI for 3 tests; 82 to 107 s before): the setup cost is found and cut, or explained.

## Comments

### @team-lead — 2026-12-03

Decided by the Principal (2026-12-03, at the close of POLY-143): build the `/finish-feature` skip of the tracker suite when `pnpm pre-pr` is green on the same sha. It is no longer an open question here. Also agreed as a working rule, not a build item: a hand-started CI run is for loops that change CI or its scripts, or a first full run of a large change; a small tested fix on an already-green branch goes straight to the PR.

Found at the close of POLY-143: the telemetry receiver test file showed two separate timing faults in one day (the flush test, d7fc9c33; the session-vanish race, fixed in 7f615fea). If a third appears, review that file's timing-dependent tests as a set.

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-184-ci-and-test-follow-ups-2`. POLY-186 (PR #193) merged first; its criterion 5 is ticked here from `build` run 47234474508 on 4bb013c6.

Placed from devops-engineer's hand-off of 2026-12-03 (POLY-143, the withdrawn F9): two `vite build` runs of `apps/web` on one tree give 458 files, 451 byte-identical and 7 that differ, all from three random tokens: the build time (`version.json`, its `.br` and `.gz`, the `x-sveltekit-version` header in `build/server/chunks/internal.js`, and the `version.json` etag in `build/adapter-node.js`), the global name `__sveltekit_` plus six random characters (`build/server/chunks/instance.js`), and rolldown's `ROLLDOWN_FILE_URL_` ids (one `.map` file). Any later byte comparison of two web builds has to normalise these three first. Other route sets were not measured.

### @team-lead — 2026-12-03

Scope confirmed by the Principal, 2026-12-03: groups A and B; the harness items and the left-open items moved to POLY-187. The Principal also gave the word to drive this loop to its merge. Estimate before inventory: $80 to $120. Standing limits: the Compose pin is not changed; nothing is added to the privileged `build` job in `build.yml`; no scanner ignore; any check removed or narrowed comes to the Principal first.
