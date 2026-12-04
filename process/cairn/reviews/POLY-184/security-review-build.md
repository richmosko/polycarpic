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

## Addendum: final review of 30975530..c90c0b27

Read: the diff for `pre-pr.mjs`, `changes.mjs`, `docs/INFRA/index.html` and `infra/README.md`, and the `it(` lines of qa's F9 reds
(3c72fc19) and `pre-pr-readers-covered.test.ts`. One probe: `selectReaders` for a change to `infra/ops/lib/stack.py` and for one to
`packages/db/sql/roles.sql`, run with node, reading only. Nothing else run.

**Verdict: not yet. Accept once F13 lands. F9, F10 and F12 are closed, and the INFRA text says what I ruled, apart from F13's one phrase.**

- **F9 closed.** `imageKey` is now `evalIf(<image job's if:>, keys, cairnRun)`, read from the workflow being run. A Refusal there is
  re-thrown by name, and the "left to CI" list follows the same value. qa's reds cover `--keys node` and `--keys backup`.
- **F10 closed:** the tree is read as `${head}^{tree}`. **F12 closed:** each file name is quoted. The wording issue is replaced by F13.
- **A3 tests/ci change: not a narrowing.** The selection is the same. A selected `tests/ci` file is skipped only when a planned `run` step
  is exactly the whole `tests/ci` suite, with no file arguments, and one line names the step that covers it. qa pins both directions.

### F13 (must-fix): selected `tests/infra` and `tests/layers` readers can now be dropped without a word

`readerOther` now subtracts every `tests/layers/*` file and every top-level `tests/infra/*.test.*` file, on the grounds that "the lint
job's own steps run them". Those steps are conditional: "Layer map checks" runs on `layers || node`, and "Infra lint fixtures" runs on
`image || ci`. When the diff turns neither on, the selected files are neither run nor named. Before 00e6f019 they were at least named
as not run. Probe:
- A change to `infra/ops/lib/stack.py` turns on the provision and deploy keys, not image, ci, layers or node. It selects
  `compose-real`, `env-wiring` and `provision-wiring` under `tests/infra`, and five `tests/layers` files. None of them runs and none is
  named.
- A change to `roles.sql` selects `tests/infra/backup-wiring.test.ts`. "Infra lint fixtures" does not run, and the file is not named.

This is the S10 failure in another form: a test that reads the changed file by name passes silently. It is the POLY-100 class again for
`provision-wiring`.

Fix: subtract them the same way the `tests/ci` case does. Subtract a file only when the step that runs its directory is in the plan as
`run`: `vitest run tests/layers` for `tests/layers`, and `-c tests/infra/vitest.config.ts` for top-level `tests/infra`. Otherwise either
run the file (both are plain vitest with no container, like the `tests/ci` ones) or name it as not run. Running it is preferred. Red
first: `--keys provision` plus a fixture `tests/infra` test that names a changed `infra/ops` file. That file runs or is named.

### INFRA text

- "Local check before the PR" matches the ruling: the image steps follow the job's own `if:`; no push, login or cache flag; "not run" is
  named; Trivy and the container suites are left to CI; the record's conditions are F6, F7 and S11 to S13; and the skip covers only
  the Python suite. One phrase is true only after F13: "lists the others by name".
- "Build cache" matches B3 and F4: no buildx or layer cache in `ci.yml`, `image.sh build` always `--no-cache --pull`, the reasons for
  the refusal (including the cache in main's scope that every pull request reads), `build.yml` with no cache, and the pin test named.
- The backup-key row matches F1 to F3.
- Note: pre-pr's "left to CI" list still labels the backup key "image backup step". It is now the `backup` job. This is wording only.

## Addendum: F13 at bf7cadb7

**Accept at bf7cadb7.** Read: the `pre-pr.mjs` diff `91e66a64..bf7cadb7`, the INFRA sentence, and the `it(` lines and fixture of
`tests/ci/pre-pr-readers-lint-covered.test.ts` (6ad5aa45).

- **F13 closed.** A `tests/layers` or top-level `tests/infra` reader is subtracted only when a planned `run` step has the covering
  command. Otherwise it is named as not run. `readers.mjs` is unchanged, so my two probes give the same files as before. What changes
  is how those files are reported.
  - `infra/ops/lib/stack.py` turns on provision and deploy. Neither covering step is planned, so all eight selected files are named as not run.
  - `roles.sql` does not turn on the infra step's keys (image or ci), so `backup-wiring` is named as not run.
  
  I reasoned this from the code; I did not run pre-pr. "Left to CI" now says `backup job`.
- The INFRA sentence matches the code.
- **F14 (note, fails safe, not blocking).** The layers match is `^pnpm exec vitest run tests\/layers$` against the whole `run:` body,
  trimmed. In the real `ci.yml` that body has two lines (`node scripts/layers/check.mjs`, then the vitest line), so it never matches.
  `tests/layers` readers are therefore always named "NOT run" even when the lint step does run them. qa's fixture writes a one-line
  body, so the test does not see this. It over-reports rather than under-reports, so no check is narrowed. A later fix: match one line
  of the body (the `m` flag), and give the fixture the real step body. Put it with F11 on POLY-187.
