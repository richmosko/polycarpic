---
name: verify
description: Use after a merge to main when the change has to be seen running - reading staging back, watching the main build, deciding whether the box needs install.sh - and when browser tests are run on this machine. Holds the staging read and the e2e run as scripts, what each line of the box's answer means, and the rules for a deploy, each from a recorded failure.
---

# verify

What is true on the box after a merge, read and not assumed. Every rule has a recorded failure behind it. The box is the Principal's: each read needs their `ssh-add` and their go-ahead, and nothing here writes to it.

## Read staging

```
python3 -I .claude/skills/verify/scripts/staging_read.py --sha <merge commit>
```

One fixed read-only command over ssh. The first line is the answer: `healthy` (0), `waiting` or `not-seen` (3: read again in a few minutes), `stopped` (1), `refused` (2: no key, or no answer). Then the status line, the containers and the commit's last event.

- Only the log's `candidate` line carries the commit; `verified`, `migrated`, `up` and `healthy` carry the image digest. A commit is deployed when a `healthy` line with its candidate's digest follows (recorded on POLY-307 from the box reads of 2026-12-20 and 2026-12-29; the script does this match).
- The box polls every five minutes and deploys only a green build: watch the push `build` run on the merge commit to its end before reading, and say nothing about staging until then (recorded on POLY-307: during POLY-303 the summary job of a run dispatched by hand with a base was red by design and read like a failure; the pull request's own run and the push build are the ones that count).
- `not-newer` once, with a digest the box has run before, is a stale answer from GitHub's list and clears at the next healthy deploy. A digest it has never run, or a repeat, is not (POLY-298).
- A deploy can log one fatal `schema.refused` from `worker`, `web` or `auth` with one restart a second later (the database is not accepting connections yet): the known start race, F25 in `process/cairn/reviews/POLY-104/staging-deploy.md`, not a fault of the release. The restart count it leaves is on POLY-288.
- A status that is RED for the disk alone is the images of old releases (POLY-268, whose issue is that every pulled image was kept).

## What a deploy does not do

- A deploy never updates the operator tool. A merge that touches `infra/ops/` or `infra/deploy/` needs `infra/ops/install.sh` run from a reviewed checkout, with the Principal's key and word: list it in the plan and hand over the command after the merge (recorded on POLY-307: after POLY-268 merged, the lead said the deploy alone would exercise the new code).
- A merged migration runs on staging within minutes of a green build. Settle whether staging's data passes before the merge, not after (recorded on POLY-307: POLY-303's migration ran on staging forty-two seconds after its candidate line).

## Browser tests on this machine

```
sh .claude/skills/verify/scripts/e2e_run.sh tests/e2e/<spec>.ts [-g '<title>']
```

It prints the pass and fail lines and keeps the full output in `temp/`. Screen rules for the tests themselves are in `frontend`.

- A run builds the app and starts its own database: about ninety seconds before the first test, so one run of several specs beats several runs (POLY-304).
- A spec not run locally can still hold the old rule: after a change of what a role sees, run every spec that signs in as that role, or let CI show them before the review (POLY-198's review, Author's notes: four viewer e2e tests in specs not run locally went red in CI).

## Gotchas

- `ssh-add -l` before each read: the key's timer runs out mid-session. The script checks it and answers `refused` (recorded on POLY-307).
- On the box the deploy log and `docker` need `sudo -n`; a plain call answers permission denied (recorded on POLY-307 from the read of 2026-12-25).
- A `db_gate.py` or `gh pr checks --watch` started seconds after a push can answer "no run": read that it printed rows before trusting it (recorded on POLY-307, from POLY-198's loop).
- A cancelled job with every test skipped is a hung checkout on the runner, not a red test: `gh run rerun <id> --failed` (recorded on POLY-307, from POLY-198's loop).
