# Closing steps that only some changes need

Read the part that fits the change. Each command is complete.

## The change touched `scripts/cairn/dashboard/`

Before the pull request, from the repository root. CI does not run the first, and runs the second without the dashboard pair:

```
( cd scripts/cairn/dashboard && node ./node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.app.json )
python3 scripts/cairn/check_dist_freshness.py
node --test "scripts/cairn/tests/js/**/*.test.js"
```

No `scripts/cairn/dashboard/node_modules`: say in the pull request that the type check was not run. Do not install inside a gate.

## The change touched the receiver's engine

`scripts/cairn/otel_receiver.py`, `scripts/cairn/backfill_tokens.py`, `scripts/cairn/cairn.py`, `scripts/cairn/worktree_root.py`, or anything under `scripts/cairn/cairnlib/`. The running receiver holds the code from before the merge. After the pull on `main`:

```
python3 scripts/cairn/otel_receiver.py --stop
python3 scripts/cairn/otel_receiver.py --ensure-running </dev/null
python3 scripts/cairn/otel_receiver.py --status
```

`--status` must print `engine: current`. `engine: stale` at any later time means a merge skipped this.

A change to how tokens are attributed reaches backfilled lines retroactively, and flushed `otel` lines only from the restart on.

## The issue was the last open one of its milestone

`scripts/cairn/cairn ls --milestone <m>` shows no other open issue. In the closing commit, with the `done` flip:

```
scripts/cairn/cairn set <milestone-id> status=done
```

Archiving (`scripts/cairn/cairn archive --milestone <id> --dry-run`, then without `--dry-run`) moves the milestone and its done issues out of the board's default view. It rides a later branch, and only when the milestone no longer needs to be seen.

## The merge completes a release

Ask the Principal first; never tag unasked. The version is the milestone file's `target_tag`; a `kind: process` milestone never tags.

```
git tag -a vX.Y.Z -m "Release vX.Y.Z — <milestone name>"
git push origin vX.Y.Z
gh release create vX.Y.Z --generate-notes --draft --title "vX.Y.Z — <milestone name>"
```

The Principal curates and publishes the draft. `## Releases` in `process/STATE.md` holds one row, replaced, never appended (`process/WORKFLOW.md` → Release process has the row's template); it rides the next branch.

## The pull request is parked or dropped

Parked: `scripts/cairn/cairn set <ID> status=in-progress`, restore `## Active Feature` in STATE, commit on the branch. A fix after the `done` flip is pushed on top: `done` reaches `main` only with the merge.

Dropped: close the pull request and ask the Principal to let the branch go, on origin and here (`git push origin --delete <branch>`, `git branch -D <branch>`; both need their word). A feature branch that is not merged counts as an open loop for as long as it exists, whatever its issue's status: with a second one open, every later loop's own cost is filed under `lead-shared` and belongs to no loop's total.
