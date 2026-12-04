---
id: POLY-184
title: CI and test follow-ups 2
status: in-progress
milestone: POLY-D
parent: null
blocked_by: []
assignee: devops-engineer
labels: [ci, tooling]
priority: P3
pr: null
created: 2026-12-03
updated: 2026-12-03
---

Items left open when POLY-143 closed (2026-12-03), and the follow-ups that loop found. None blocks a feature. The inventories with evidence are `process/cairn/reviews/POLY-143/inventory-qa.md` and `inventory-devops.md`; the scope decision is `scope.md`.

## Carried over from POLY-143's criteria

- [ ] The sign-up test seeds run through the `sql.ts` worker with one owner and entity per describe block (`tests/db/auth-signup-invite.test.ts`).
- [ ] If the `db` job's same-day median on `main` passes its budget: the serial group runs beside the parallel one on a second Postgres cluster (POLY-141 ruling).
- [ ] The host-psql fallback in `tests/db/helpers/pg.ts` checks for psql >= 16 or is removed.
- [ ] `tests/infra/image` is explained on macOS (two local runs failed different tests each time, 2026-11-15).
- [ ] Two runners can use the browser suite at once on one machine, or WORKFLOW gives the slot to one named runner per stage.
- [ ] Harness containers: labels (marker, owner pid and start time, checkout path); `startServer()` removes labelled orphans; the container ends when its owner dies; `stop()` registered for exit, SIGINT and SIGTERM; `poly147-bench` and other fixed-name containers likewise; a one-line `pnpm` script removes labelled orphans; CI unaffected.

## Found in POLY-143

- [ ] `deploy-real` now sets the length of a full CI run (775 s on run 47193564807; its "Real deploy" step is about 600 s). `process/cairn/reviews/POLY-143/deploy-real.md` has the reading; decide what to cut.
- [ ] `/finish-feature` skips the cairn suite when `pnpm pre-pr` was green on the same sha (the skill's text is pinned by tests: red test first). Deferred by the Principal, 2026-12-03.
- [ ] `infra/ci/*` ships in the runtime image although the app runs none of it (Dockerfile copies the build stage's whole `/app`; `.dockerignore` does not drop `infra/`). seceng: P3, least privilege, not a hole.
- [ ] The Compose pin (`infra/deploy/compose-version` 5.7.1) against Docker Desktop's 5.8.1 on the Principal's Mac: `pnpm pre-pr`'s Compose step fails locally. Moving the pin touches the checksums, the staging box, test fixtures and INFRA; 5.8.x is unmeasured against the policy lint.
- [ ] ESLint does not cover `tests/ci` or `tests/db`.
- [ ] `tests/db/web-server-limits.test.ts` needs `pnpm --filter @poly/web build` first.
- [ ] Buildx cache for the image jobs.
- [ ] `process/cairn/reviews/POLY-150/build-review.md` line 157 quotes a dummy secret; reword it so a gitleaks rule update cannot flag it.
- [ ] `infra/ci/slot-waits.mjs` line 2: the usage comment shows two arguments, the script takes three.
- [ ] No test pins that pre-pr's `full log:` line sits inside each failed step's own section.
- [ ] The limit-tests e2e leg took 138 s in CI for 3 tests (82 to 107 s before): find the setup cost.
- [ ] A second `workflow_dispatch` on a branch cancels the first (`concurrency` group by ref); say so in WORKFLOW's CI-dispatch note.
- [ ] Every other OPEN row of the two inventories (container-suite lock, redundancy audit, cost attribution and loop caps).

## Found in POLY-186

- [ ] `pnpm pre-pr` builds the image and runs `infra/ci/image.sh check` against it, or says by name that it did not (today it leaves `image` to CI).
- [ ] A check finds every workflow that calls a changed `infra/ci` script and compares their setup steps (`tests/ci/shared-script-setup.test.ts` covers `image.sh`; extend it to the other shared scripts or state why not).
- [ ] A check, or a pre-pr step, runs the tests that read a changed file by name (the POLY-100 pin test read `build.yml` as text and missed a host `node` call in the privileged job).
- [ ] The `image` job sets the length of a full CI run (867 to 899 s on POLY-143's last runs): find what can be cut or cached.

## Comments

### @team-lead — 2026-12-03

Decided by the Principal (2026-12-03, at the close of POLY-143): build the `/finish-feature` skip of the tracker suite when `pnpm pre-pr` is green on the same sha. It is no longer an open question here. Also agreed as a working rule, not a build item: a hand-started CI run is for loops that change CI or its scripts, or a first full run of a large change; a small tested fix on an already-green branch goes straight to the PR.

Found at the close of POLY-143: the telemetry receiver test file showed two separate timing faults in one day (the flush test, d7fc9c33; the session-vanish race, fixed in 7f615fea). If a third appears, review that file's timing-dependent tests as a set.

### @team-lead — 2026-12-03

Feature started. Branch: `feature/poly-184-ci-and-test-follow-ups-2`. POLY-186 (PR #193) merged first; its criterion 5 is ticked here from `build` run 47234474508 on 4bb013c6.

Placed from devops-engineer's hand-off of 2026-12-03 (POLY-143, the withdrawn F9): two `vite build` runs of `apps/web` on one tree give 458 files, 451 byte-identical and 7 that differ, all from three random tokens: the build time (`version.json`, its `.br` and `.gz`, the `x-sveltekit-version` header in `build/server/chunks/internal.js`, and the `version.json` etag in `build/adapter-node.js`), the global name `__sveltekit_` plus six random characters (`build/server/chunks/instance.js`), and rolldown's `ROLLDOWN_FILE_URL_` ids (one `.map` file). Any later byte comparison of two web builds has to normalise these three first. Other route sets were not measured.
