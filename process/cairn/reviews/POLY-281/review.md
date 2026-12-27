# POLY-281 review

Risk script: `high`, surfaces box (the tracker's engine) and gate (`.claude/`, workflow tests). Neither is one of the security surfaces, so one reviewer: a `Plan` agent started with `model: "fable"`, briefed from `assets/reviewer-brief.md` only.

## First read: `a2668c1c8..727b06a38`

No blocking finding.

| Finding | Outcome |
|---|---|
| NOTE. `metrics_sync.sh` hid every commit failure behind `|| true`: a held index lock printed `synced` with the lines still local | Fixed: a commit is made only when the two files changed, and its failure is a refusal. Test with a held lock; planted |
| NOTE. A left `main` is resolved to its milestone in one place, with no test | Fixed: a live-receiver test leaves `main` for a branch inside a milestone; planted, caught |
| NOTE. `branch_bucket` must hold the plain form or every export on `main` flushes; no test | Fixed: a live test stays on `main` for three exports and expects one row; planted, caught |
| NOTE. `m.group(2).isascii()` is dead code | Removed |
| NOTE. `--first-parent`, "newest merge wins" and an explicit `--until` have no isolating test | Fixed: three tests, three plants, caught |
| NOTE. The window ends at the merge while the receiver credits the tail after it to the loop | Said on the card: cost includes the steps after the merge, step and tool counts do not. Held by a test |
| NOTE. A dropped pull request whose branch stays is an open loop, and later loops' cost goes to `lead-shared` | `closing.md` now says so and that the branch is let go with the Principal's word. Not changed in code: a parked loop has the same shape |
| NOTE. `closing.md` named `scripts/metrics_sync.sh` without its folder, and described a refused pull that cannot happen (the metrics folder is ignored on `main`) | Sentence removed; a test holds that every script path the file names exists |
| NOTE. The live test sat below the `__main__` block and took a port from the pid | Fixed: the block is last, and the port is one the system hands out |
| NOTE. `state.last_issue_bucket` is written and no longer read | Removed |
| NOTE. Criterion 3: the three old skills are unchanged, not reduced | The criterion is ticked as folded, with their deletion named as POLY-283's; noted on POLY-283 |
| NOTE. The identity hook row of the guards table is backed only by a path check | The table now cites the two existing tests that run the hook for a session with no agent type and in the main checkout |

Found by the author's own plants and runs before the first read: the first receiver fix did not work until the branch was known before a first flush (a live test showed it); a branch change did not flush before the receiver had flushed once; one line the plants showed to be redundant was removed; the live test raced the receiver's handler and failed 1 run in 6 until it waited for the first flush.

## Second read: `727b06a38..2ace595f6`

No blocking finding. It found all twelve first-read notes recorded truthfully.

| Finding | Outcome |
|---|---|
| NOTE. The reviewed sha was a placeholder | Fixed: below |
| NOTE. `metrics_sync.sh`: if `git status` itself fails, the commit is skipped and the script can still print `synced` | Kept. A worktree broken that far fails the pull that follows, which is a refusal; no test holds that |
| NOTE. `test_staying_on_main_does_not_flush_at_every_export` proves a negative with a 0.6 second wait: on a slow runner it can pass with the fault present, never fail without it | Kept. Its plant was caught on this machine; on a slow runner the test is weaker, not wrong |

## Not checked by the reviewer

- Whether the 40 plants were run and caught: it read the list. (The author ran them: 40 of 40.)
- Whether the fixture's milestone file gives an active window. (The milestone test's plant was caught, which it could not be otherwise.)
- Whether a real session transcript writes its title and agent name as the fixtures assume. (The author read this session's own transcript: a `custom-title` record and an `agent-name` record with the same text, no agent type.)
- The ingest and flush branches of `metrics_sync.sh`: no test reaches them. (Run once for real on this branch; it answered `synced`.)
- Whether CI selects `tests/workflow/`.
- The pull request and its checks.

## Reviewed sha

`2ace595f6`. The one commit after it changes only this record; `risk.py --base 2ace595f6` prints `low` for it.
