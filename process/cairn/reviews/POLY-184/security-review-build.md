---
kind: review
issue: POLY-184
author: seceng
---

# POLY-184 — seceng: review of the build at 30975530

Read: the diff `a5c7a973..30975530` for `ci.yml`, `aggregate.mjs`, `pre-pr.mjs`, `readers.mjs`, `pre_pr_record.py`, the finish-feature
skill, `eslint.config.js` and `package.json`, and `record-format.md` at df10d832. I read the `it(` lines of qa's `backup-job`,
`cache-refusal` and `pre-pr-record` tests. One probe: `selectReaders` on five changed paths, run with node, reading only. No
container and no suite run.

**Verdict: accept, with one must-fix (F9). F10 to F12 are notes that can move to POLY-187.**

## Met

- **record-format.md at df10d832** folds F6 to F8 as I meant. A failed step of the cairn job before the suite means no record, failures in
  other jobs don't count, and there is no record with `--workflow` or `--repo`. The skill runs the root form, so the two strings are the same
  string. The code matches: `earlierOk` covers only the cairn job's steps up to the suite, the record is written only when `a.workflow` and
  `a.repo` are both undefined, and the skill passes and runs `python3 scripts/cairn/run_tests.py --gate finish`.
- **S11 to S14 / A4.** The stale record is removed at start. The record is written only from a clean start tree, and only when the suite
  step is `ran-ok`. It goes in the git dir, written to a temporary file with mode 0600 and then renamed. The reader compares the whole
  40-hex commit and tree, the toplevel, `status --porcelain` (untracked files count), a single suite entry and the exact command; anything
  else refuses with a reason. Only the Python suite is skipped: the JS suite, svelte-check and the `dist/` check are untouched. qa's tests
  include F6, F7, the stale record and the record not being in the tree.
- **S1 to S6 / A1, when the image runs.** The steps are derived from `ci.yml`, and `RUN_ONLY` refuses any other step of the image job by
  name, so an added push or login step is refused. The build runs in the pre-pr checkout. `GIT_COMMIT` is the only build arg. The route
  count comes from the step's own output; a missing output means the check step does not run, and the inherited value is overridden.
  Trivy, the derivatives and the container tests are skipped with reasons. The last line is never a bare green when the image did not run.
- **F1 to F3 / B1.**
  - The `image` job's `if:` still names image, node and backup, and only the two backup steps left it, so every row of my B2 table stays.
  - `backup` is in `app.needs`, in the aggregate's job list and in `REQUIRED.backup`.
  - The new job is gated by the backup key alone, with `contents: read`, `persist-credentials: false`, no secret, no buildx cache and no
    step-level `if:`.
- **Compose in the backup job.** It runs the same `install-compose.sh` (pinned version, sha256 checked, C-81) and the same equality check
  against `infra/deploy/compose-version` as the image job. C-83's one-Compose rule governs the box. This is a second runner held to the
  same pin, so nothing is weakened.
- **F4 / S15, S16.** `cache-refusal.test.ts` covers `cache-from`, `actions/cache`, `no-cache: false`, `image.sh build` called from
  `build.yml`, a registry cache in a `run:` and a Trivy cache directory. It also checks that `image.sh build` keeps both flags with cache
  variables set, and that no cache sits in a job with more rights. Each has its control.
- **A5.** It adds `no-eval`, `no-implied-eval` and `no-new-func` for `tests/ci` and `tests/db` and turns no rule off.
- **S9 / A3.** Nothing in `ci.yml` calls `readers.mjs`. The selector fails wide: a change to `build.yml` or `image.sh` selects about 40
  files, including `tests/infra/build-pins-poly100.test.ts`.

## F9 (must-fix): the image job's trigger is a hand-kept key, narrower than CI's

`pre-pr.mjs` sets `imageKey = keys.has('image')`. CI's `image` job runs on `image || node || backup`. On a diff that turns on only
`node` (app or package code, which is what goes into the image: C-80's build-tooling check and the auth smoke), pre-pr does not build
the image. It also prints no "image NOT built or checked" line, because that line is printed only when `imageKey` is true. Its last line
is a bare `pre-pr: green`, and "left to CI" omits `image` because it is keyed on `keys.has('image')` too. That breaks criterion A1 ("or
says by name that it did not") and S5, and it is the same drift POLY-186 was: a second, narrower copy of a condition CI holds.

Fix: decide the trigger with `evalIf(<the image job's own if:>, keys, cairnRun)` read from the workflow, the evaluator pre-pr already
uses for steps, never a key name in the script. Use the same value for the "left to CI" list. Tests, red first: with `--keys node`,
and again with `--keys backup`, the image runs, or is named as not run with its reason. A mutant job `if:` that drops `node` changes
pre-pr's behaviour.

## Notes (not blocking; POLY-187 or this loop at the builder's choice)

- **F10.** The record's `tree` is read as `HEAD^{tree}` at the end of the run, while `commit` is the `head` from the start. If HEAD moves
  during a long run, the record holds a commit and a tree that don't belong together. The reader then refuses, so this fails safe. Use
  `${head}^{tree}`.
- **F11.** The local tag `polycarpic:ci` is shared by every worktree on the machine. Another worktree's build between this run's build
  and its check means the check tests the other tree's image while the record says `image: ran-ok`. The skip does not read that field,
  and the one-container-at-a-time rule covers it in practice. A later fix: check the image id the build step produced.
- **F12.** The reader-test command joins file names into a shell string. The names come from the checkout's own `tests/ci` listing, so
  this adds nothing a committed test file could not already do. Still, quote each one. Also, "reader tests NOT run here" lists
  `tests/infra` and `tests/layers` files that pre-pr's lint steps do run (`vitest run tests/layers`, `tests/infra/vitest.config.ts`). That
  wording misleads; it is not a gap.
