---
kind: deliverable
issue: POLY-184
author: devops-engineer
target: process/cairn/reviews/POLY-184/record-format.md
---

# The pre-pr green record (A1 image line, A4 skip), for seceng against S1 to S6 and S11 to S14

One record, one writer (`infra/ci/pre-pr.mjs`), one reader (`scripts/cairn/pre_pr_record.py`, called by the `/finish-feature` skill). Nothing here is built yet.

## Where it lives (S13)

`<absolute git dir of the checkout pre-pr was run from>/pre-pr-record.json`, from `git rev-parse --absolute-git-dir`. In a worktree that is the worktree's own `.git/worktrees/<name>/`: untracked by construction, never in a commit, and a different worktree reads a different file. File mode 0600, written to a temporary name and renamed. The reader looks only at its own checkout's git dir.

## Fields (JSON, one object)

| field | value |
|---|---|
| `schema` | `1`. The reader ignores any other value. |
| `commit` | the 40-hex `git rev-parse HEAD` of the checked commit. |
| `tree` | the 40-hex `git rev-parse HEAD^{tree}`. |
| `toplevel` | absolute `git rev-parse --show-toplevel` of the checkout pre-pr ran from. |
| `written` | UTC time, informational; no expiry is read from it. |
| `steps` | list of `{job, name, command, status}` for every step of lint, cairn and guard, `status` one of `ran-ok`, `failed`, `skipped`, `not-run`. The cairn suite entry has `command` exactly `python3 scripts/cairn/run_tests.py --gate finish`, the string pre-pr runs. |
| `image` | `ran-ok`, or `not-run` with a `reason` (`no-image-key`, `--no-image`, `docker-unavailable`). It is never `ran-ok` unless the build and `image.sh check` both passed. |
| `overall` | `green` (every planned step `ran-ok` or named `skipped`/not-run by design) or `red` (any step `failed`). Informational: the reader never keys on it. |
| `not_run` | names of what pre-pr never runs here, always including `Trivy scans` (this loop). |

## When it is written (S11)

At the end of every run that started on a clean working tree and in which the cairn Python suite step itself ran and exited 0, whatever the other steps did (on a machine whose Compose is not the pin, the pin step always fails; a rule keyed on the whole run would never write). It is not written when the tree was dirty at the start (a dirty run checks only HEAD), when `cairn-changes.sh` said the suite need not run (`--cairn-run false` or `ledger`), when the cairn suite step failed or never ran, or when the run was refused before the steps. Two further conditions: every step of the `cairn` job that precedes the suite must be `ran-ok` or skipped by design, else no record (the steps share the checkout, `GITHUB_ENV` and `GITHUB_OUTPUT`; failures in other jobs do not count); and no record when `--workflow` or `--repo` is given (only the default invocation binds to what CI runs). A stale record is deleted when pre-pr starts, so a run that ends without the cairn suite passing leaves none. Each step's own result is recorded in `steps`, and `overall` is `red` if any step failed. The last line stays red for a red run, exactly as today (`pre-pr: N step(s) failed: ...`), and for a run with the image not built or checked it reads `pre-pr: green (image NOT built or checked: <reason>)` and never the bare `pre-pr: green` while the image key is on. A `--no-image` run, a run where Docker did not answer and one with the image key off each still write the record: the skip binds to the cairn suite entry alone.

## What the reader does (S12, S14)

`pre_pr_record.py check` exits 0 (skip) only when all hold: the file exists in this checkout's git dir; `schema` is 1; `commit` equals `git rev-parse HEAD` and `tree` equals `HEAD^{tree}` (both full 40-hex, compared whole); `toplevel` equals this checkout's; `git status --porcelain` is empty; the cairn suite entry is `ran-ok` (any other step may be `failed`, `skipped` or `not-run`) with exactly the skill's own command string (the skill passes its string, the reader compares). The skill runs the suite in the root form, `python3 scripts/cairn/run_tests.py --gate finish` (not from inside `scripts/cairn`), so the two strings are the same string. Anything else prints the reason and exits 1, and the suite runs as today. The skill then prints `cairn suite skipped: pre-pr green on <12-hex sha>`.

Only the Python suite is skipped. The board.js suite, svelte-check and the `dist/` freshness check keep running unless the record lists them as `ran-ok` with the skill's same command (they are not steps of CI's cairn job today, so they run). Forgery by hand is out of scope (same user, CI's `cairn` job is the backstop).

## The image step in pre-pr (S1 to S6)

- Derived from `ci.yml`'s `image` job: the steps "Build the image (local, no push)", "Sign-in route count..." and "Built-image check" are taken from the workflow like lint's, with the same refuse class for anything unclassified. No hand-written docker line (S2). Install-Compose, Trivy install and scans are in SKIP with the reason "not run locally this loop" (S4 holds by absence; named in the last line).
- Runs in pre-pr's clean checkout of HEAD, which is the build context (S1). `image.sh build` gets only `GIT_COMMIT` from the plan's env; no secret, ssh, host network, mount or push (S2, S6). The image tag is the one `image.sh` already makes, `polycarpic:ci`, local only.
- `EXPECTED_ROUTES` is the output of `auth-route-count.mjs` in that checkout; an inherited `EXPECTED_ROUTES` is dropped from the step environment (S3).
- Default on when the diff's change keys include `image` (or `node`, as the job's `if:` has it) and `docker info` answers; `--no-image` skips. Off or Docker down: named, not green (S5).
- A container step: one at a time on this machine, announced to the lead.

## Tests to write red first (qa)

Writer: no record when the cairn step before the suite failed and the suite exited 0, none with `--workflow` or `--repo`; no record for `--cairn-run false`; none for a dirty tree; none when the cairn suite step failed; a record IS written when another step failed (overall `red`, the cairn entry `ran-ok`) and when the image was not run; stale record deleted at start; record has the 40-hex sha and tree and the exact command. Reader: honoured on a clean match; refused after one commit, after a modified tracked file, for a record copied from another worktree's git dir (different `toplevel`), for a different command string, for schema 2, for a 12-hex sha. Skill text pin: the skip line and the other suites still run. Image: plan holds no `push`, `login`, `ghcr.io`, `--secret`; an exported wrong `EXPECTED_ROUTES` is not used; no docker on PATH names the skipped steps.
