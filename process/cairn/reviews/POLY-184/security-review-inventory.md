---
kind: review
issue: POLY-184
author: seceng
---

# POLY-184 — seceng: review of the inventory (02506e3b) and the lead's decisions (0e2a4600)

Read: `inventory.md`, the last comment on POLY-184, `ci.yml` (`image` job end, `app` aggregate), `infra/ci/aggregate.mjs`,
`infra/ci/changes.mjs` (`backup` key), `tests/infra/vitest.backup.config.ts`, `tests/infra/backup/stack.ts`. Nothing run.

**Verdict: accept the decisions, with three must-fix conditions on the B1 backup job (F1 to F3) and two notes.**
Refusing the buildx cache while pinning S15 and S16 is enough (F4). A1's form is accepted against S1 to S6 (F5).

## B1: the backup tests as a parallel job

The backup suite builds its own Postgres and tools images (`tests/infra/backup/stack.ts`) and uses none of the `image`
job's images, so moving it moves no row of my B2 table, **provided the `image` job itself is left alone**:

- **F1 (must-fix): the `image` job keeps `|| needs.changes.outputs.backup == 'true'` in its job-level `if:`.** It is tempting
  to drop it once the backup step leaves. On a backup-only PR (`infra/postgres/`, `roles.sql`, `prod.yml` are backup paths),
  that would stop the app-image check (C-80), the four Trivy scans (C-82, POLY-167 parity) and the Postgres `age`/`gosu`
  check. That narrows a control. Pin: a mutant that deletes the backup term from the `image` job's `if:` is red. The job's
  steps, and their `if:`s, are unchanged apart from removing the two backup steps.
- **F2 (must-fix): the new job is a required job in the aggregate.** If it is not in `app`'s `needs:`, in
  `aggregate.mjs`'s job list and in `REQUIRED.backup` (which becomes `['image', '<new job>']`), a red backup suite merges
  green. Pin: `tests/ci` already ties `REQUIRED` to `ci.yml` job `if:`s. Show it red on a mutant that leaves the new job out
  of `needs:`, and on one that leaves it out of `REQUIRED.backup`.
- **F3 (must-fix): the new job's terms.** These are the job-level `if: needs.changes.outputs.backup == 'true'` and no other
  condition, with `needs: changes`, `permissions: contents: read`, no secret and no token. Checkout uses
  `persist-credentials: false`. The steps are the pnpm store cache as the other jobs have it, frozen-lockfile install, the
  same `age`/`postgresql-client` apt step and the same vitest command, with no `if:` on those steps. It restores no buildx
  cache (B3 refused). The aggregate's skipped-is-fine rule then holds only when `backup=false`.
- Note: the fixed-subnet rule ("no other container suite beside it") is per host, and a separate runner is a separate host,
  so the split does not break it.

## B3: cache refused, S15/S16 pinned

- **F4 (accept): refusal plus the two pins is enough.** The pins: (a) every `build.yml` build keeps `no-cache: true` and the file
  names no `cache-from`, `cache-to`, `type=gha`, `actions/cache` or Trivy cache directory; (b) `build.yml` never calls `image.sh build`;
  (c) `image.sh build` contains `--no-cache --pull` with no variable that can remove them. Each is shown red on its mutant. With (c),
  a later loop that wants the cache has to change a pinned line, which brings it back through review. Nothing else is needed this
  loop, and S17 to S19 lapse with the cache.

## A1, A4 and the rest

- **F5 (accept, with one point for the record format): A1 default-on, `--no-image` opt-out, no local Trivy, named as not run.**
  This meets S1 to S6. The default and the opt-out are both fine because the opt-out is named in the output. Inventory row A1 says "opt-in
  `--image`". The lead's decision (default-on) overrides it, so the build follows the comment. For the record (S11 to S14),
  an `--no-image` run, a run where Docker did not answer, or one where the image key was off must still allow the cairn
  skip. The skip binds to the cairn suite step alone, so the record must carry per-step results, not one "green" flag. I'll read
  this in `record-format.md`.
- B2 "leave it" with the recorded reason: accept. S21 holds.
- B4 measure first, setup only: accept (S24).
- A7: the inventory says the old fingerprint stays and no entry is added. Accept. That fingerprint is the POLY-150 test file's
  entry, not this review note's. Removing the line adds no flagged line, so the guard's range scan stays clean.
- A3: the inventory's `git grep` of changed paths is literal-path only. S10 still applies: a test reading a path built at run
  time is run on any change under `infra/`, `.github/` or `Dockerfile`.
- A2: S7's transitive follow (a script that calls another `infra/ci` script) is not in the inventory's plan. It is still a condition.

## Addendum: `record-format.md` at 746b3e17

Read against S1 to S6 and S11 to S14, together with `ci.yml`'s `cairn` job. Nothing run. **Accept, with F6 and F7 to build and F8 to settle in the skill text.**

**The question: "another step failed, the cairn suite passed" is acceptable for the skip.** The skip replaces one local run of
the Python suite. That suite's result depends on the committed tree, and the record binds the commit, the tree, the toplevel,
a clean tree and the command. A lint, guard, image or Compose-pin failure says nothing about that suite. The red run still ends
red, `overall` stays informational, and CI's required `cairn` job runs the suite again on the PR. The one way another step can
matter is through the suite's own environment, which F6 covers.

- **F6 (must-fix): the steps of the `cairn` job before the suite are `ran-ok` or skipped by design.** pre-pr runs on after a
  failure, and the steps share `GITHUB_ENV`, `GITHUB_OUTPUT` and the checkout. So a failed earlier step in the same job
  ("Parse the real tracker", the change detection) can leave the suite running in a changed or partial environment. Failures in
  other jobs don't count. Test: a fixture where the step before the suite fails and the suite exits 0 writes no record.
- **F7 (must-fix): no record when `--workflow` or `--repo` is given.** With `--workflow`, the SKIP validation is off and the step set
  comes from a file other than `ci.yml`. With `--repo`, the checked repository is not the reader's. Only the default invocation
  binds to what CI runs. Test: a run with either flag, the suite green, writes none.
- **F8 (settle before the build): one command string.** CI runs `python3 scripts/cairn/run_tests.py` from the root, and pre-pr
  appends `--gate finish`. The skill runs `( cd scripts/cairn && python3 run_tests.py --gate finish )`. A comparison of two different
  strings means nothing unless the skill passes the root form. Preferred: the skill runs the suite in the root form, so it runs what it
  passes. If that cannot be done, a test shows both forms collect the same test files.
- Accept the rest: the git-dir location and mode 0600 (S13); deleting a stale record at start; whole 40-hex comparisons and the
  `toplevel` match (S12); only the Python suite skipped, with the JS suite, svelte-check and `dist/` still run (S14); the image steps
  taken from `ci.yml`, building in the clean checkout, with an inherited `EXPECTED_ROUTES` dropped, Trivy named as not run, and the
  last line never a bare green while the image key is on (S1 to S6).
