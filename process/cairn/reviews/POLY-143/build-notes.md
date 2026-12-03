---
kind: build-notes
issue: POLY-143
author: devops-engineer
---

# Existing tests changed by the devops build (POLY-143d), old and new

qa's new red tests were not edited. These are tests that existed before this loop and had to change because the code they read moved. Each row is one assertion; "loosened" says whether the new assertion accepts something the old one refused.

## D1: the cairn detector moved from the inline `ci.yml` step to `infra/ci/cairn-changes.sh`

`tests/ci/ci-workflow.test.ts` gains `cairnBody()` = the cairn job's `run:` bodies plus the text of `infra/ci/cairn-changes.sh`. Where a test read `runOf(w.jobs.cairn!)` for the detector, it reads `cairnBody()`.

| test | old assertion | new assertion | loosened? |
|---|---|---|---|
| cairn filter literals are byte-identical to 31d62ab | the cairn job's run text contains the PATTERN, EXCLUDE and PINNED_RULINGS literals | the job's run text plus the script contains the same three literals, unchanged | no |
| every git diff that feeds a filter passes --no-renames (C16) | every `git diff` line in `changes` and in `cairn` carries `--no-renames` | same, the cairn lines now taken from `cairnBody()` | no |
| cairn: no shell ancestry check remains; the anchor comes from anchor.mjs (C19) | the body has no `merge-base`, no `ANCHOR_RELEVANT`, names `infra/ci/anchor.mjs`, and contains `= "ledger_only=true"` | the body has exactly one `merge-base`, and it is `merge-base --is-ancestor "$BASE" HEAD` (the ruling's base check, D1); the other three assertions are unchanged | **yes, by one line**: a `merge-base` is now allowed, once, in that exact form. The anchor lookup itself is still only in anchor.mjs |
| cairn: writes run=true, run=ledger and run=false; run=false once (C18) | `echo "run=false"` once; `echo "run=ledger"` and `echo "run=true"` at least once | `emit false` once; `emit ledger` and `emit true` at least once (the script's one writer, `emit`, appends the line) | no |
| C21: GH_TOKEN is set only as step env on the step that runs anchor.mjs | a step with `GH_TOKEN` in its env has a run matching `infra/ci/anchor.mjs`; holders are `cairn` and `changes` | the run must match `infra/ci/(anchor.mjs\|cairn-changes.sh)`; holders still exactly `cairn` and `changes` | **yes**: the cairn job's token step runs the script that calls anchor.mjs. The script calls anchor.mjs only for a `pull_request` with ANCHOR=1, so a dispatch never reaches anchor.mjs; the token itself is in the whole step's env, dispatch included, and the step's run body is exactly `bash infra/ci/cairn-changes.sh`, with no GH_TOKEN, curl, wget, gh or nc in the script. Seceng should judge this one |
| C16: the filter diffs are NUL-separated | `--no-renames -z` on every filter diff in both jobs; the cairn run text converts with `tr '\0' '\n'` | same, cairn read from `cairnBody()` | no |
| cairn: a BASE..HEAD of ledger paths only gives run=ledger | run text matches `/run=ledger/` and `/LEDGER/` | `cairnBody()` matches `/emit ledger/` and `/LEDGER/` | no |

`tests/ci/anchor.test.ts`: "the tracker leg of LEDGER and PINNED_RULINGS equal the EXCLUDE and PINNED_RULINGS literals" read them from `ci.yml`; it reads them from `infra/ci/cairn-changes.sh`. The literal comparison is unchanged. Its test "ci.yml holds no `merge-base --is-ancestor`" is untouched and still passes (the check is in the script, not in ci.yml).

Unchanged and still passing: the ci.yml tests that pin the cairn job's other steps, `permissions`, the changes job's anchor wiring.

One env change in ci.yml, not a test: the cairn detect step now sets `EVENT_NAME`, `BASE` (`github.event.pull_request.base.sha || inputs.base`), `ANCHOR`, and keeps `GH_TOKEN`, `PR_HEAD`, `REPO`, `HEAD_REF` for anchor.mjs.

## D25: `tests/ci/audit-exemption.test.ts` (seceng reviewed da19b1ef)

The test of the one-advisory list became "ignores no advisory" (`auditConfig` absent). The date test and the clock-override test were removed with the date. The package.json, ci.yml audit step and production-install tests are unchanged.

## Review batch: exit rule in `tests/ci/ci-e2e.test.ts`

| test | old assertion | new assertion | loosened? |
|---|---|---|---|
| the real step passes the exit rule | the one `exit 0` is on the affected-only line, as `; then echo "..."; exit 0; fi` | the same line may also write `E2E_STEP_SKIPPED=1` to `$GITHUB_ENV` first (`; then echo "E2E_STEP_SKIPPED=1" >> "$GITHUB_ENV"; echo "..."; exit 0; fi`); one `exit 0`, same place, same mutations red | **yes, by one clause**: the marker write before the echo |
