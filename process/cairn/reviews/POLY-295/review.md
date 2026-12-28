# POLY-295 review

Risk script: `high`, surfaces gate (`db_gate.py`, its test file) and box (`.github/workflows/ci.yml`). No security surface is named, so one reviewer: a `Plan` agent started with `model: "fable"`, briefed from `risk-review`'s `assets/reviewer-brief.md`.

## Reviewed shas

- general: `50ef5c56f`
- blocking open: none

## First read: `9a0638846..2cd2043ba`

No blocking finding. All three criteria found met.

| Finding | Outcome |
|---|---|
| NOTE. A pull request's run is trusted because `ci.yml` runs pull requests into `main` only, and no test pinned that line | Fixed: pinned by a test, with its own plant |
| NOTE. The literal input `full` also gets the name `ci (base full)`; it is safe only through the 40-hex check in the `changes` job, which no test tied to the gate | Fixed: that check is pinned in the same test, with its own plant |
| NOTE. The "db was skipped" reason named another base as the cause, which the gate has by then ruled out | Fixed: the text names what happened |
| NOTE. A stale comment in the test file | Fixed |
| NOTE. The `fullmatch` plant proves a message, not a guard | Fixed: the plant's name says so |

## Second read: `2cd2043ba..50ef5c56f`

No blocking finding. All five notes found answered; nothing new.

## Not checked

The reviewer ran nothing. Kept limit: a branch that edits `run-name` in its own `ci.yml` could show a base it did not use; that edit is a `ci.yml` change, which `risk.py` calls high.

## Evidence

`tests/workflow/test_poly292_db_gate.py`: 45 tests. `plants.json`: 11 of 11 caught. One real dispatched run, 52257249155 on `2cd2043ba`, is named `ci (base 9a0638846e5496606e0fb4dd1f5f28360b13e115)`, the merge base.

`pnpm pre-pr` exits 1 on this Mac for any change under `.github/`: the Compose version pin (5.8.1 installed, 5.7.1 pinned) and Homebrew's shellcheck raising SC2337 through actionlint. All 7 findings are that one rule, in scripts this branch does not change. Every other step is green. The first push of this branch went out on that exit 1 before the two failures were read; they were read afterwards and are these two.
