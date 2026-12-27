# POLY-292: review

Reviewer: a fresh `Plan` agent started with `model: "fable"`, briefed from `.claude/skills/risk-review/assets/reviewer-brief.md`. Surface: gate. It ran nothing.

## First read: `731e93656..4babd423b`

### Blocking, both fixed in `bc0b76d11`

| Finding | Fix |
|---|---|
| A run whose `db` was skipped passed when its `changes` job was green, whatever base the run was filtered from. A dispatch with a late base made a `packages/db` change pass with no database test run | A skipped `db` never passes. Whether the change selects a database test is asked of CI's own filter (`infra/ci/changes.mjs`) on this branch's path list; `--dispatch` replaces a run that skipped `db`, once |
| `git diff --name-only` follows renames and quotes paths; CI uses `--no-renames -z`. A file moved out of `packages/` answered `not-needed` | The path list is built as CI builds it; a test moves a file out |

### Notes

| Note | Outcome |
|---|---|
| `--base HEAD` turned the gate off | The option is gone; the base is `origin/main` |
| Newest-first had no test | Test with an older green run listed before a newer red one; planted |
| The refusal of a run still going, without `--dispatch`, had no command-line test | Test; planted |
| The shard count was not checked | The shard list is read from the `db` job of `ci.yml`; a missing or extra shard refuses |
| `gh run watch` outlasts a foreground shell call | The skill sentence says to run it in the background. The refusal names `gh run rerun` for a cancelled or flaky run |
| "enforced" on the Gotchas line about rewritten texts overstated: the gate reads `db` jobs only | That line now says "enforced for database tests only" |
| Paths outside the two folders that select `db` (`apps/migrate/`, `infra/postgres/`, `ci.yml`) answer `not-needed` | Kept, as the issue scopes it; the answer text now says other paths are left to the pull request's own run |

## Second read: `4babd423b..8aa354f35`

No blocking finding; both earlier ones closed, each with an isolating test. Three notes:

| Note | Outcome |
|---|---|
| A hand dispatch on the head with a late base that still selects one database area shows three green shards with fewer files run, and passes; a run does not show its base | Kept, and told to the Principal: no skill makes such a dispatch, and showing the base means a change to `ci.yml`, which is its own issue |
| The dirty-tree check ran after the filter, so an uncommitted edit to `changes.mjs` could answer `not-needed` | Fixed after the read: the check comes first; test; planted |
| On an open pull request a ledger-only push makes `--dispatch` start a full-range run each time | Kept: the script is run before the review, not after every push; the skill says to run it again only after a commit that touches the two folders |

## Not checked by the reviewer

Any run or plant.

## Third read: `8aa354f35..a997c338f`

No blocking finding. Reviewed sha: `a997c338f`; after it, only this record. Found sound: the commit that moves the dirty-tree check first (its test fails both when the check is removed and when it sits after the filter), and this record's account of both earlier reads. One note, kept: with that check first, a docs-only branch with an uncommitted tracked edit answers `refused` and not `not-needed`; it fails closed and the message says what to do.

## Not shown by any test or run

The dispatch path has not started a real CI run: this change touches neither folder, so the script answers `not-needed` on its own branch. Against three real past runs the verdict was right (PR #291's red run refused, its green run passed).
