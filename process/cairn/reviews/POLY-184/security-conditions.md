---
kind: ruling-input
issue: POLY-184
author: seceng
---

# POLY-184 — seceng: conditions a build must meet

Read at `57434514`: `.github/workflows/ci.yml` (`image`, `deploy-real`, triggers), `build.yml` cache lines, `infra/ci/image.sh`,
`infra/ci/pre-pr.mjs` (header, SKIP, cairn substitution, result lines), `.claude/skills/finish-feature/SKILL.md` gate block,
`.gitleaksignore`, POLY-143 `deploy-real.md`, POLY-186 `security-read.md`, SECURITY §8 (C-80 to C-83) and T-64, T-92, T-93, T-94.
Nothing run. Each condition is numbered S1…; "Test" says how it is shown, and every pin is shown red on its mutant.

## Threat frame for this loop

Anyone who can run code in a PR job already decides that PR's own results (they can edit the workflow). So a PR-side
change matters for security only where it (a) crosses into a trust context the PR does not control (the privileged
`build` job in `build.yml`, main-scope caches every PR reads, the developer's machine), or (b) removes a check that is
the named control in SECURITY. The release path stays: `build.yml` builds with no cache, scans, attests; C-83 verifies.
A PR check removed does not ship a bad image, but it moves the failure to a red `main` build, which itself costs
security (no attested image, no post-merge scan, the weekly Debian refresh blocked).

## A1. `pnpm pre-pr` builds the image and runs `image.sh check`

What runs on the developer's machine: `docker build` of the root Dockerfile (dependency code runs inside the build
container's install stage, as in CI), then `image.sh check`, which starts the image twice with `--network none --cap-drop ALL`.

- **S1. Build context is pre-pr's clean checkout of the committed HEAD, never the working tree.** The working tree holds
  untracked files (`temp/`, `.env*`, local secret files) that `.dockerignore` may not name; a build context sends them to
  the daemon and a `COPY . .` stage puts them in a layer. Test: the pre-pr plan shows the build's `cwd`/context is the
  checkout path; a mutant that passes the repo root is red.
- **S2. The local build passes no `--secret`, `--ssh`, `--network host`, extra `--build-arg` beyond `GIT_COMMIT`, no bind
  mount, no `--privileged`, and never logs in or pushes.** It calls `image.sh build` exactly as CI does (one code path, no
  local variant). Test: the build step is derived from `ci.yml`'s `image` job, as pre-pr's other steps are (refuse class
  for any step it cannot classify), not a hand-written docker line.
- **S3. `EXPECTED_ROUTES` comes from `infra/ci/auth-route-count.mjs` run in the clean checkout, the same step CI runs.**
  Never a number from the developer's environment: pre-pr must not read an inherited `EXPECTED_ROUTES`. Test: pre-pr run
  with a wrong `EXPECTED_ROUTES` exported still computes the true count.
- **S4. Trivy, if pre-pr runs the scan, is a per-platform pinned binary with a sha256 check (as actionlint is, `infra/ci/actionlint.json`).**
  `install-trivy.sh` is Linux-only and uses sudo; pre-pr must not call it on the Mac or fall back to a Homebrew `trivy`.
  Test: a mismatched sha256 fails the step by name. If the scan is not run locally, pre-pr says so by name (S5).
- **S5. "Did not" is named, and never counts as green for the image.** When Docker is absent or the step is skipped,
  pre-pr prints which image steps did not run and why; the final line is not a bare `pre-pr: green` for the image keys.
  Test: run with `docker` off PATH; output names the skipped steps.
- **S6. The local image is tagged only `polycarpic:ci` (or a pre-pr-specific local tag) and nothing is pushed or tagged
  with a registry name.** Test: grep of the derived plan for `push`, `login`, `ghcr.io`.

## A2. Shared-script setup comparison (`tests/ci/shared-script-setup.test.ts` extended)

What a wrong build lets through: a workflow that calls a shared `infra/ci` script under a setup the script does not have,
which is POLY-186 exactly. On the security side the case that matters is the privileged pair: a script called by
`build.yml`'s `build` or `siblings` that runs host `node`, `pnpm`, `npm`, `npx` or `corepack` makes the next fix reach for
an install in `build` (refused form (a), T-64).

- **S7. The set of scripts is discovered from the workflow text of every workflow (`run:` bodies calling `infra/ci/*`,
  followed transitively through `bash`/`source`/`.` of another `infra/ci` script), never a hand-kept list.** Test: a
  mutant workflow calling a new `infra/ci/x.sh` from two jobs with different setup is red.
- **S8. For each script called from `build` or `siblings`, every mode they invoke runs no package-manager or host `node`
  (POLY-186 condition 5, read from the script).** If this already exists, the extension must not narrow it. Test: today's
  pin stays red on a mutant `image.sh check` that calls `node`.

## A3. Run the tests that read a changed file by name

What a wrong build lets through: a test that reads a workflow or script as text (the build.yml pins, C-81/C-82
build-once) is not run on a change to that file, so a POLY-100-class defect reaches `main`.

- **S9. The selector only adds runs locally; it never narrows what CI runs.** CI's job filters stay in `changes.mjs` and
  nowhere else (C-81). Test: no `ci.yml` step consumes the selector's output.
- **S10. Fail closed: a test whose read target it cannot resolve to a literal path (glob, computed path, `readdirSync`)
  runs on any change under `infra/`, `.github/`, `Dockerfile`.** Test: a fixture test reading `build.yml` via a joined
  path is selected when `build.yml` changes.

## A4. `/finish-feature` skips the cairn suite when pre-pr was green on the same sha

The CI `cairn` job is a required status and is untouched, so the skip removes a local duplicate, not a gate. The risk is a
stale record: the suite was green on another commit or another tree.

- **S11. The record is written by pre-pr only, and only after the cairn suite step itself ran and passed.** A run where
  `cairn-changes.sh` gave `run=false` or `ledger` writes no skip record (the suite did not run). Test: pre-pr with
  `--cairn-run false` writes none.
- **S12. It binds to the full 40-hex commit sha and its tree sha, and to the exact command run (`python3 scripts/cairn/run_tests.py --gate finish`).**
  The skill skips only when `git rev-parse HEAD` and `HEAD^{tree}` equal the record and `git status --porcelain` is empty
  (pre-pr checks the committed HEAD, so dirty files are unchecked). Test: one commit after the record, or one modified
  tracked file, and the skill runs the suite.
- **S13. The record lives outside the tracked tree (the worktree's git dir or the gitignored `temp/`), is never committed, and is
  read only by the skill.** A record carried by a commit, or read from another worktree, is ignored. Test: a record for the sha
  placed under another worktree is not honoured.
- **S14. Only the Python suite step is skipped. The board.js suite, svelte-check and the `dist/` freshness check run as
  today unless the record shows pre-pr ran each with the same command.** The skill prints "cairn suite skipped: pre-pr
  green on <sha>". Test: the skill's pinned text (red test first, as the issue says).
- Forgery by hand is out of scope: the same user could run the suite; CI's `cairn` job is the backstop. Noted, not a condition.

## B1. Buildx cache for the image jobs in `ci.yml`

Who writes which cache: `ci.yml` runs on `pull_request` and `workflow_dispatch`. A PR run writes in its own ref scope and
reads its own scope and `main`'s; a dispatch on a branch writes that branch's scope. **The cross-scope path is `main`'s scope**,
which every PR reads. It is written by `ci.yml` dispatched on `main`, and, by the cache-token technique (code in any step
can read the runner's cache token), by any code that runs in a `main`-ref job: `build.yml`'s `release-lint` installs and
runs dependency code. A poisoned `main` entry then reaches every PR's `image` job: a false-green PR image check, code run
in a `contents: read` job with no secrets. It reaches the release only if a cached layer is restored where the image is
attested, which T-94 refuses.

- **S15. `build.yml` keeps `no-cache: true` on all four builds, restores nothing (`cache-from`, `type=gha`, `actions/cache`,
  Trivy DB cache), and gains no step (standing limit).** Test: the existing build-workflow pin, plus a mutant adding
  `cache-from` to any of the four builds is red.
- **S16. The cache is opt-in in `ci.yml` only: `image.sh build` keeps `--no-cache --pull` as its default, and cache flags
  enter through an argument or env set by the `ci.yml` step, never a default in the script.** `build.yml` does not call
  `image.sh build` today; a test pins that it never does. Test: `image.sh build` with no cache env produces `--no-cache`.
- **S17. No job that restores a buildx cache holds any permission beyond `contents: read`, any secret, or `id-token`.**
  `deploy-real` (runs the image under sudo on the runner) may use it only on the same terms. Test: pin over `ci.yml`.
- **S18. `--pull` stays and every `FROM` stays digest-pinned, so a cached layer cannot replace a base.** Cache entries are
  scoped per job (`scope=`), and no PR or dispatch step writes to `main`'s scope by name.
- **S19. Fidelity, not a block:** a cached `apt-get upgrade` layer keeps old Debian packages, so the PR scan can differ
  from `build.yml`'s (more findings, not fewer). If devops measures that, the remedy is a cache scope that rolls weekly,
  never a scanner ignore.

## B2. Cuts to the `image` job

These are controls and must not be removed, narrowed or made conditional on a new condition:

| Step | Control |
|---|---|
| `image.sh check` on the app image (no package manager, no `node_modules`, `User` node, no build tooling, auth smoke) | C-80 ("checked on the built image, in the PR image job and in build.yml") |
| Trivy scan of the app, Postgres, Caddy and tools images | C-82; PR/build scan parity (POLY-167, `image-scan-parity.test.ts`) |
| Postgres `age` present / `gosu` absent; container tests (`SHOW server_version` = tag, file capabilities, secret modes, Caddy headers) | C-80 (Postgres minor held), C-70 |
| web bundle packages = `apps/web/bundle-packages.txt`, picomatch refused | C-82 |
| `.trivyignore` format/expiry check inside `image.sh scan` | C-82 |
| The pinned Compose version check | C-83 (one exact Compose version) |

- **S20. Allowed without the Principal: running these in parallel jobs, sharing a built image between them via an
  artifact within the run, the pnpm store cache (C-81 allows it), the buildx cache under S15–S18.** An image passed as
  an artifact between PR jobs is a PR-scope object (no cross-trust path). Any of the table's rows dropped, moved behind
  an `if:` it does not have today, or reduced to fewer images needs my review and the Principal's word.

## B3. Cuts to `deploy-real`

`deploy-real` is C-83's "shown on a test machine" evidence (T-real) and the R-35 recovery proof.

- **S21. Refused: an environment override of `HEALTH_WAIT` (or the restore wait) in `infra/ops/lib/stack.py`.** It puts a
  knob on the production rollback window that an env file could shorten; and the 120 s floor in `2-rollback.test.ts` is
  a ruling (B6). Any test-only window must be a constant the installed tool cannot read at deploy time; I would still
  refuse it without the architect.
- **S22. Allowed: splitting part 1 and part 2 onto separate runners**, if each runner keeps the sweep step and the undo step
  with `always()`, the sweep still gates the upload ("nothing is published unless this passes"), no runner gains a token,
  and each runs under the same `deploy` filter. Test: pin each split job's sweep `if:` and the upload's `steps.sweep.outcome == 'success'`.
- **S23. No case of the five files is dropped or marked skip-in-CI.** A cut that removes C28, B7 or the rollback case
  needs the Principal.

## B4. Limit-tests e2e leg

- **S24. The cut is to setup only; the three tests (web server limits, S6/S7 of POLY-161) still run on every PR that
  reaches them and still fail by name when the build is missing.**

## Items with no security side beyond the standing rules

- ESLint over `tests/ci` and `tests/db`: widens coverage (C-11, C-44 lint bans now reach those dirs). Only condition: no
  security rule is turned off for them; a file-level disable names the rule and the reason.
- `tests/db/web-server-limits.test.ts` builds `@poly/web` or fails by name: none.
- POLY-150 `build-review.md` line 157: remove the value, describe it in words; no `.gitleaksignore` entry (the removal adds
  no matching line); gitleaks over the branch range clean.
- `slot-waits.mjs` usage comment: none.
- pre-pr `full log:` line test: none.
- WORKFLOW note on a second `workflow_dispatch` cancelling the first: none.
