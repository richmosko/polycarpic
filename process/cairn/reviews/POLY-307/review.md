# POLY-307 review

Risk script: `high`, surface gate (`.claude/` and `tests/workflow/`). One reviewer, a `Plan` agent started with `model: "fable"`, also briefed to read the box checklist because the script runs ssh to staging. No security reviewer: the change names none of auth, tenancy, ledger, migrations, secrets or imports, and no path under `docs/SECURITY/`.

## Reviewed shas

- general: `7042b558c`
- blocking open: none

## General reviewer

Three reads: `c2d04bc68..d4dd95afe`, `..739584e40`, `..7042b558c`.

| Finding | Outcome |
|---|---|
| BLOCKING. Five rules cited POLY-303, POLY-268 and POLY-198 for failures those records do not hold | Fixed in `739584e40`: each event is recorded with its date in a comment on POLY-307 and cited there. The POLY-268 event rests on the lead's own note of 2026-12-21, which is not in the tree |
| BLOCKING. No test called `main()`: `refused`, the exit codes and the `--sha` check were untested; `not-seen` and `status` had no plant | Fixed in `739584e40`: `main` takes its runner and printer; class `Main` covers every exit code and refusal; plants added |
| NOTE. No test pinned the ssh argv; `polyops` has sudo without a password, so the fixed string is the only limit on what the key does | Fixed: the whole argv and the timeout are asserted; planted and caught |
| NOTE. A superseded commit still answers `healthy` | Fixed in `2925ffca5`: the answer names the later candidate, and the docstring says so |
| NOTE. A log that could not be read answered `not-seen` | Fixed in `2925ffca5`: `refused` |
| NOTE. The record called the hand run "full"; the red summary job is for a dispatch with a base | Fixed in `7042b558c` |
| NOTE. F25 names `worker`, the rule said `web` | Fixed in `7042b558c` |
| NOTE. `sick` with no `--sha`, and `red` on the not-seen and waiting paths, have no isolating test | Left: none can make a wrong `healthy` |
| NOTE. The skill calls a stale `not-newer` and a disk-only RED benign; the script answers `stopped` for both | Left: the script reports, the rule says how to read it |
| NOTE. The go-ahead quoted for the first real read was given for POLY-298 | True: the read was of the same box in the same hour under the same loaded key; said to the Principal at the merge question |

## Not checked by the reviewer

No test or plant was run, and the script was not run. Run 52416259532, the `deploy.log` times and the POLY-198 events are the author's reading, not in the tree.

## Author's notes

- The tests were written with the code, not before it.
- Planted faults: 17 listed in `plants.json`; 17 of 17 caught on `2925ffca5`. One survived the first run because no test isolated the digest match; a test was added.
- The script was run against the box three times in this loop, read-only, each answering `healthy` for `1b729343d`.
- `e2e_run.sh` was not run in this loop and has no test.
- `pnpm pre-pr` green on `d4dd95afe`, `739584e40` and `7042b558c`.
